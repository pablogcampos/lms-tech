-- Centro de Calidad v2. Apply in an authorized staging environment first.
begin;
create sequence if not exists public.quality_v2_code;
create table if not exists public.quality_v2_records (
 id uuid primary key default gen_random_uuid(),
 code text not null unique default ('QC-' || lpad(nextval('public.quality_v2_code')::text, 7, '0')),
 kind text not null check (kind in ('Incidencia','Feedback','Monitoreo','Plan de acción')),
 request_key uuid not null,
 request_hash text not null,
 created_by bigint not null references public.usuarios(id),
 creator_name text not null,
 campaign_id uuid references public.quality_campaigns(id),
 supervisor_id uuid references public.quality_supervisors(id),
 advisor_id uuid references public.quality_advisors(id),
 title text not null check (length(trim(title)) between 3 and 200),
 description text not null check (length(trim(description)) between 3 and 5000),
 state text not null default 'Pendiente' check (state in ('Pendiente','En gestión','Regularizada','Cerrada','Realizado','Confirmado','En ejecución','Completado','Validado')),
 criticality text check (criticality in ('Baja','Media','Alta','Crítica')),
 happened_at timestamptz not null default now(),
 due_at timestamptz,
 regularized_at timestamptz,
 closed_at timestamptz,
 details jsonb not null default '{}'::jsonb check (jsonb_typeof(details)='object'),
 search_text text generated always as (lower(code || ' ' || title || ' ' || description)) stored,
 version integer not null default 1 check (version>0),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 unique(created_by,request_key),
 check (due_at is null or due_at>=happened_at),
 check (regularized_at is null or regularized_at>=created_at),
 check (closed_at is null or closed_at>=created_at)
);
create index if not exists quality_v2_record_kind_date on public.quality_v2_records(kind,created_at desc);
create index if not exists quality_v2_record_campaign_date on public.quality_v2_records(campaign_id,created_at desc);
create index if not exists quality_v2_record_supervisor_date on public.quality_v2_records(supervisor_id,created_at desc);
create index if not exists quality_v2_record_advisor_date on public.quality_v2_records(advisor_id,created_at desc);
create index if not exists quality_v2_record_state_date on public.quality_v2_records(state,created_at desc);

create table if not exists public.quality_v2_events (
 id uuid primary key default gen_random_uuid(), record_id uuid not null references public.quality_v2_records(id),
 actor_id bigint not null references public.usuarios(id), actor_name text not null,
 action text not null, from_state text, to_state text, note text not null default '',
 created_at timestamptz not null default now()
);
create index if not exists quality_v2_events_record_date on public.quality_v2_events(record_id,created_at);
create table if not exists public.quality_v2_evidence (
 id uuid primary key default gen_random_uuid(), record_id uuid not null references public.quality_v2_records(id),
 content bytea not null check (octet_length(content) between 1 and 8388608),
 mime text not null default 'image/png' check (mime='image/png'), filename text not null,
 created_at timestamptz not null default now()
);
create index if not exists quality_v2_evidence_record on public.quality_v2_evidence(record_id);
create table if not exists public.quality_v2_links (
 record_id uuid not null references public.quality_v2_records(id),
 target_kind text not null check (target_kind in ('Alerta','Incidencia','Feedback','Monitoreo','Plan de acción')),
 target_id uuid not null, created_at timestamptz not null default now(),
 primary key(record_id,target_kind,target_id)
);
create table if not exists public.quality_v2_plan_tasks (
 id uuid primary key default gen_random_uuid(), plan_id uuid not null references public.quality_v2_records(id),
 title text not null check (length(trim(title)) between 3 and 200),
 responsible text not null default '', due_at timestamptz,
 done_at timestamptz, note text not null default '', created_at timestamptz not null default now()
);
create index if not exists quality_v2_tasks_plan on public.quality_v2_plan_tasks(plan_id);
create table if not exists public.quality_v2_matrices (
 id uuid primary key default gen_random_uuid(), campaign_id uuid not null references public.quality_campaigns(id),
 name text not null, channel text not null, active boolean not null default true,
 created_by bigint not null references public.usuarios(id), created_at timestamptz not null default now(),
 unique(campaign_id,name,channel)
);
create table if not exists public.quality_v2_matrix_versions (
 id uuid primary key default gen_random_uuid(), matrix_id uuid not null references public.quality_v2_matrices(id),
 version integer not null check (version>0), criteria jsonb not null check (jsonb_typeof(criteria)='array'),
 published_at timestamptz, created_by bigint not null references public.usuarios(id), created_at timestamptz not null default now(),
 unique(matrix_id,version)
);
create table if not exists public.quality_v2_recommendations (
 id uuid primary key default gen_random_uuid(), record_id uuid not null references public.quality_v2_records(id),
 course_id bigint not null, reason text not null, status text not null default 'Recomendada'
   check(status in ('Recomendada','Revisada','Descartada')),
 created_by bigint not null references public.usuarios(id), created_at timestamptz not null default now(),
 unique(record_id,course_id)
);
create table if not exists public.quality_v2_settings (
 key text primary key, value jsonb not null, updated_by bigint not null references public.usuarios(id),
 updated_at timestamptz not null default now()
);
create table if not exists public.quality_v2_access (
 user_id bigint primary key references public.usuarios(id),
 profile text not null check (profile in ('Jefe de Calidad','Monitor de Calidad','Formador')),
 campaign_id uuid references public.quality_campaigns(id),
 active boolean not null default true,
 granted_by bigint not null references public.usuarios(id),
 updated_at timestamptz not null default now(),
 check (profile='Jefe de Calidad' or campaign_id is not null)
);

do $$ declare t text; begin
 foreach t in array array['records','events','evidence','links','plan_tasks','matrices','matrix_versions','recommendations','settings','access'] loop
  execute format('alter table public.quality_v2_%I enable row level security',t);
  execute format('revoke all on public.quality_v2_%I from anon, authenticated',t);
  execute format('grant all on public.quality_v2_%I to service_role',t);
 end loop;
end $$;
revoke all on sequence public.quality_v2_code from public,anon,authenticated;
grant usage,select on sequence public.quality_v2_code to service_role;

create or replace function public.quality_v2_create(p_record jsonb,p_evidence jsonb,p_tasks jsonb) returns jsonb
language plpgsql set search_path=public as $$
declare old quality_v2_records; row quality_v2_records; image jsonb; task jsonb;
begin
 perform pg_advisory_xact_lock(hashtextextended(concat(p_record->>'created_by',':',p_record->>'request_key'),0));
 select * into old from quality_v2_records where created_by=(p_record->>'created_by')::bigint and request_key=(p_record->>'request_key')::uuid;
 if found then
  if old.request_hash<>p_record->>'request_hash' then raise exception 'Idempotency conflict' using errcode='23505'; end if;
  return jsonb_build_object('id',old.id,'duplicate',true);
 end if;
 if jsonb_array_length(p_evidence)>5 then raise exception 'Too many evidence files'; end if;
 row:=jsonb_populate_record(null::quality_v2_records,p_record);
 insert into quality_v2_records(kind,request_key,request_hash,created_by,creator_name,campaign_id,supervisor_id,advisor_id,title,description,state,criticality,happened_at,due_at,details)
 values(row.kind,row.request_key,row.request_hash,row.created_by,row.creator_name,row.campaign_id,row.supervisor_id,row.advisor_id,row.title,row.description,row.state,row.criticality,row.happened_at,row.due_at,row.details) returning * into row;
 for image in select * from jsonb_array_elements(p_evidence) loop
  insert into quality_v2_evidence(record_id,content,filename) values(row.id,decode(image->>'data','base64'),image->>'filename');
 end loop;
 if row.kind='Plan de acción' then
  for task in select * from jsonb_array_elements(p_tasks) loop
   insert into quality_v2_plan_tasks(plan_id,title,responsible,due_at)
   values(row.id,task->>'title',coalesce(task->>'responsible',''),nullif(task->>'due_at','')::timestamptz);
  end loop;
 end if;
 insert into quality_v2_events(record_id,actor_id,actor_name,action,to_state,note)
 values(row.id,row.created_by,row.creator_name,'Creación',row.state,'Registro creado');
 return jsonb_build_object('id',row.id,'duplicate',false);
end $$;
revoke all on function public.quality_v2_create(jsonb,jsonb,jsonb) from public,anon,authenticated;
grant execute on function public.quality_v2_create(jsonb,jsonb,jsonb) to service_role;

create or replace function public.quality_v2_transition(p_id uuid,p_version integer,p_actor bigint,p_name text,p_state text,p_note text) returns integer
language plpgsql set search_path=public as $$
declare previous text; next_version integer;
begin
 select state into previous from quality_v2_records where id=p_id and version=p_version for update;
 if not found then raise exception 'Record changed' using errcode='40001'; end if;
 update quality_v2_records set state=p_state,version=version+1,updated_at=now(),regularized_at=case when p_state='Regularizada' then now() else regularized_at end,closed_at=case when p_state in ('Cerrada','Cerrado','Validado') then now() else closed_at end
 where id=p_id returning version into next_version;
 insert into quality_v2_events(record_id,actor_id,actor_name,action,from_state,to_state,note)
 values(p_id,p_actor,p_name,'Estado',previous,p_state,p_note);
 return next_version;
end $$;
revoke all on function public.quality_v2_transition(uuid,integer,bigint,text,text,text) from public,anon,authenticated;
grant execute on function public.quality_v2_transition(uuid,integer,bigint,text,text,text) to service_role;

create or replace function public.quality_v2_complete_task(p_task uuid,p_actor bigint,p_name text,p_note text) returns uuid
language plpgsql set search_path=public as $$
declare parent uuid;
begin
 select plan_id into parent from quality_v2_plan_tasks where id=p_task and done_at is null for update;
 if not found then raise exception 'Task unavailable' using errcode='40001'; end if;
 update quality_v2_plan_tasks set done_at=now(),note=p_note where id=p_task;
 insert into quality_v2_events(record_id,actor_id,actor_name,action,note) values(parent,p_actor,p_name,'Actividad completada',p_note);
 return parent;
end $$;
revoke all on function public.quality_v2_complete_task(uuid,bigint,text,text) from public,anon,authenticated;
grant execute on function public.quality_v2_complete_task(uuid,bigint,text,text) to service_role;
commit;
