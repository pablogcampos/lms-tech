-- Independent, additive room booking module. Apply explicitly after review.
create table if not exists public.room_spaces (
  id text primary key check (id ~ '^[a-z][a-z0-9-]{1,39}$'),
  name text not null,
  capacity integer check (capacity is null or capacity between 1 and 1000),
  active boolean not null default true,
  open_time time not null default '09:00',
  close_time time not null default '18:00',
  weekdays integer[] not null default '{1,2,3,4,5}',
  slot_minutes integer not null default 30 check (slot_minutes in (15,30,60)),
  min_minutes integer not null default 30 check (min_minutes between 15 and 480),
  max_minutes integer not null default 240 check (max_minutes between 15 and 720),
  min_notice_minutes integer not null default 60 check (min_notice_minutes between 0 and 10080),
  max_notice_days integer not null default 90 check (max_notice_days between 1 and 365),
  approval_required boolean not null default false,
  allow_outside_hours_request boolean not null default false,
  email_domain text,
  priority_note text not null default '',
  use_rules text not null default '',
  updated_at timestamptz not null default now(),
  check (open_time < close_time and min_minutes <= max_minutes)
);
insert into public.room_spaces(id,name,priority_note) values
  ('capacitacion','Sala de capacitación','Prioridad para actividades formativas.'),
  ('directorio','Sala de directorio','Prioridad para reuniones corporativas y gerenciales.')
on conflict (id) do nothing;

create table if not exists public.room_bookings (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  space_id text not null references public.room_spaces(id),
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  requester_name text not null,
  area text not null,
  email text not null,
  purpose text not null,
  commitment boolean not null check (commitment),
  status text not null check (status in ('Pendiente','Confirmada','Rechazada','Cancelada','Finalizada')),
  auto_confirmed boolean not null default false,
  exception_reason text,
  recurrence_id uuid,
  cancel_token_hash text unique,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  completed_at timestamptz,
  cancelled_at timestamptz,
  check (starts_at < ends_at),
  check (extract(second from starts_at)=0 and extract(second from ends_at)=0),
  check (mod(extract(minute from starts_at)::integer,5)=0 and mod(extract(minute from ends_at)::integer,5)=0)
);
create index if not exists room_bookings_range_idx on public.room_bookings(space_id,starts_at,ends_at);
create index if not exists room_bookings_email_idx on public.room_bookings(lower(email),starts_at);
create index if not exists room_bookings_status_idx on public.room_bookings(status,starts_at);

create table if not exists public.room_blocks (
  id uuid primary key default gen_random_uuid(),
  space_id text not null references public.room_spaces(id),
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  reason text not null,
  recurrence_id uuid,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  check (starts_at < ends_at),
  check (extract(second from starts_at)=0 and extract(second from ends_at)=0),
  check (mod(extract(minute from starts_at)::integer,5)=0 and mod(extract(minute from ends_at)::integer,5)=0)
);
create index if not exists room_blocks_range_idx on public.room_blocks(space_id,starts_at,ends_at);

-- A unique five-minute slot covers both confirmed bookings and blocks.
-- Trigger writes are in the same transaction as their source record, so two
-- simultaneous requests cannot both occupy the same room and time.
create table if not exists public.room_occupancy (
  space_id text not null references public.room_spaces(id),
  slot_at timestamptz not null,
  booking_id uuid references public.room_bookings(id) on delete cascade,
  block_id uuid references public.room_blocks(id) on delete cascade,
  primary key (space_id,slot_at),
  check ((booking_id is null) <> (block_id is null))
);
create index if not exists room_occupancy_booking_idx on public.room_occupancy(booking_id);
create index if not exists room_occupancy_block_idx on public.room_occupancy(block_id);
create or replace function public.room_sync_occupancy() returns trigger
language plpgsql set search_path=public as $$
begin
  if tg_table_name='room_bookings' then
    if tg_op <> 'INSERT' then delete from public.room_occupancy where booking_id=old.id; end if;
    if tg_op <> 'DELETE' and new.status='Confirmada' then
      insert into public.room_occupancy(space_id,slot_at,booking_id)
      select new.space_id,slot,new.id from generate_series(new.starts_at,new.ends_at-interval '5 minutes',interval '5 minutes') slot;
    end if;
  else
    if tg_op <> 'INSERT' then delete from public.room_occupancy where block_id=old.id; end if;
    if tg_op <> 'DELETE' and new.active then
      insert into public.room_occupancy(space_id,slot_at,block_id)
      select new.space_id,slot,new.id from generate_series(new.starts_at,new.ends_at-interval '5 minutes',interval '5 minutes') slot;
    end if;
  end if;
  return null;
end; $$;
revoke all on function public.room_sync_occupancy() from public, anon, authenticated;
grant execute on function public.room_sync_occupancy() to service_role;
drop trigger if exists room_booking_occupancy on public.room_bookings;
create trigger room_booking_occupancy after insert or update of space_id,starts_at,ends_at,status or delete
  on public.room_bookings for each row execute function public.room_sync_occupancy();
drop trigger if exists room_block_occupancy on public.room_blocks;
create trigger room_block_occupancy after insert or update of space_id,starts_at,ends_at,active or delete
  on public.room_blocks for each row execute function public.room_sync_occupancy();

create table if not exists public.room_incidents (
  id uuid primary key default gen_random_uuid(),
  space_id text not null references public.room_spaces(id),
  booking_id uuid references public.room_bookings(id) on delete set null,
  type text not null check (type in ('Falta de limpieza','Mobiliario desordenado','Daño de equipos','Incumplimiento del horario','Ambiente no liberado','Otros')),
  description text not null,
  occurred_at timestamptz not null,
  assignee text,
  status text not null default 'Pendiente' check (status in ('Pendiente','En atención','Resuelta')),
  evidence_name text,
  evidence_type text,
  evidence_bytes bytea,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (octet_length(evidence_bytes) <= 5242880)
);
create index if not exists room_incidents_space_date_idx on public.room_incidents(space_id,occurred_at);

create table if not exists public.room_history (
  id bigserial primary key,
  entity_type text not null check (entity_type in ('booking','block','space','incident')),
  entity_id text not null,
  actor_id bigint,
  action text not null,
  before_data jsonb,
  after_data jsonb,
  created_at timestamptz not null default now()
);
create index if not exists room_history_entity_idx on public.room_history(entity_type,entity_id,created_at);
create table if not exists public.room_rate_events (
  id bigserial primary key,
  key_hash text not null,
  created_at timestamptz not null default now()
);
create index if not exists room_rate_events_key_time_idx on public.room_rate_events(key_hash,created_at);

insert into public.lms_permisos(clave,modulo,descripcion) values
  ('rooms.manage','Reserva de Ambientes','Administrar ambientes, reservas e incidencias')
on conflict(clave) do nothing;
insert into public.roles(nombre,descripcion) values
  ('GestorAmbientes','Gestión de salas y reservas para la Jefatura de Capacitación y Calidad')
on conflict(nombre) do nothing;
insert into public.lms_rol_permisos(rol_id,permiso)
select id,'rooms.manage' from public.roles where nombre in ('Administrador','GestorAmbientes')
on conflict do nothing;

alter table public.room_spaces enable row level security;
alter table public.room_bookings enable row level security;
alter table public.room_blocks enable row level security;
alter table public.room_occupancy enable row level security;
alter table public.room_incidents enable row level security;
alter table public.room_history enable row level security;
alter table public.room_rate_events enable row level security;
revoke all on public.room_spaces,public.room_bookings,public.room_blocks,public.room_occupancy,
  public.room_incidents,public.room_history,public.room_rate_events from anon,authenticated;
grant select,insert,update,delete on public.room_spaces,public.room_bookings,public.room_blocks,
  public.room_occupancy,public.room_incidents,public.room_history,public.room_rate_events to service_role;
grant usage,select on sequence public.room_history_id_seq,public.room_rate_events_id_seq to service_role;
