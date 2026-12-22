-- Additive tracking for HTML lessons only. The existing completion record remains authoritative.
alter table public.lecciones add column if not exists html_min_visible_seconds integer not null default 0;
do $$ begin
  if not exists (select 1 from pg_constraint where conrelid = 'public.lecciones'::regclass and conname = 'lecciones_html_min_visible_seconds_check') then
    alter table public.lecciones add constraint lecciones_html_min_visible_seconds_check
      check (html_min_visible_seconds between 0 and 86400);
  end if;
end $$;
update public.lecciones set html_min_visible_seconds = 0 where html_min_visible_seconds <> 0;

create table if not exists public.html_step_tracking (
  usuario_id bigint not null references public.usuarios(id) on delete cascade,
  leccion_id bigint not null references public.lecciones(id) on delete cascade,
  first_access_at timestamptz not null default clock_timestamp(),
  last_access_at timestamptz not null default clock_timestamp(),
  visible_seconds integer not null default 0 check (visible_seconds >= 0),
  fractional_seconds numeric(6,3) not null default 0 check (fractional_seconds >= 0 and fractional_seconds < 1),
  active_session_id uuid,
  last_tick_at timestamptz,
  primary key (usuario_id, leccion_id)
);
alter table public.html_step_tracking add column if not exists fractional_seconds numeric(6,3) not null default 0;
create index if not exists html_step_tracking_lesson on public.html_step_tracking(leccion_id);
alter table public.html_step_tracking enable row level security;
revoke all on public.html_step_tracking from anon, authenticated;
grant select, insert, update, delete on public.html_step_tracking to service_role;

-- A row lock serializes heartbeats across tabs and app instances. A new session takes
-- ownership; stale sessions cannot add time. At most 15 seconds are charged per ping.
create or replace function public.html_tracking_sync(
  p_user_id bigint, p_lesson_id bigint, p_session_id uuid, p_event text
) returns public.html_step_tracking
language plpgsql security definer set search_path = '' as $$
declare
  current_row public.html_step_tracking;
  v_now timestamptz := clock_timestamp();
  elapsed numeric;
  whole_seconds integer;
begin
  if p_event not in ('start', 'tick', 'stop') or p_session_id is null then
    raise exception 'Evento de seguimiento HTML inválido';
  end if;
  if not exists (select 1 from public.lecciones where id = p_lesson_id and tipo_contenido = 'HTML') then
    raise exception 'El paso no es HTML';
  end if;
  insert into public.html_step_tracking(usuario_id, leccion_id, first_access_at, last_access_at)
  values (p_user_id, p_lesson_id, v_now, v_now)
  on conflict (usuario_id, leccion_id) do nothing;
  select * into current_row from public.html_step_tracking
    where usuario_id = p_user_id and leccion_id = p_lesson_id for update;
  if p_event = 'start' then
    update public.html_step_tracking set active_session_id = p_session_id,
      last_tick_at = v_now, last_access_at = v_now
      where usuario_id = p_user_id and leccion_id = p_lesson_id returning * into current_row;
  elsif current_row.active_session_id = p_session_id then
    elapsed := round(least(15, greatest(0, extract(epoch from v_now - current_row.last_tick_at))), 3);
    whole_seconds := floor(current_row.fractional_seconds + elapsed);
    update public.html_step_tracking set visible_seconds = visible_seconds + whole_seconds,
      fractional_seconds = current_row.fractional_seconds + elapsed - whole_seconds,
      last_tick_at = case when p_event = 'stop' then null else v_now end,
      active_session_id = case when p_event = 'stop' then null else p_session_id end,
      last_access_at = v_now
      where usuario_id = p_user_id and leccion_id = p_lesson_id returning * into current_row;
  end if;
  return current_row;
end $$;
revoke all on function public.html_tracking_sync(bigint,bigint,uuid,text) from public, anon, authenticated;
grant execute on function public.html_tracking_sync(bigint,bigint,uuid,text) to service_role;
