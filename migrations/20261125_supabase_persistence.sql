-- Preserve timestamps emitted by the local adapter.
alter table public.curso_asignaciones add column if not exists created_at timestamptz default now();
alter table public.progreso_lecciones add column if not exists created_at timestamptz default now();
-- Backend-only persistence. Existing JWT authentication/authorization stays in Express.
create table if not exists public.lms_state (
 name text primary key check (name in ('learning','tutor')),
 payload jsonb not null check (jsonb_typeof(payload)='object'),
 revision bigint not null default 1 check (revision>0),
 updated_at timestamptz not null default now()
);
alter table public.lms_state enable row level security;
revoke all on public.lms_state from anon, authenticated;
grant select,insert,update on public.lms_state to service_role;
create or replace function public.lms_state_compare_swap(p_name text,p_revision bigint,p_payload jsonb)
returns boolean language plpgsql security invoker set search_path = '' as $$
declare n integer;
begin
 if p_revision=0 then
  insert into public.lms_state(name,payload,revision) values(p_name,p_payload,1) on conflict(name) do nothing;
 else
  update public.lms_state set payload=p_payload,revision=revision+1,updated_at=now() where name=p_name and revision=p_revision;
 end if;
 get diagnostics n = row_count;
 return n=1;
end $$;
revoke all on function public.lms_state_compare_swap(text,bigint,jsonb) from public,anon,authenticated;
grant execute on function public.lms_state_compare_swap(text,bigint,jsonb) to service_role;
insert into storage.buckets(id,name,public,file_size_limit) values('lms-entregas','lms-entregas',false,20971520)
on conflict(id) do update set public=false,file_size_limit=20971520;
-- No browser role can access the LMS tables directly; all access is through the authorized backend.
do $$ declare t text; begin
 foreach t in array array['roles','usuarios','cursos','modulos','lecciones','recursos','progreso_lecciones','curso_asignaciones','certificados','evaluaciones','evaluacion_preguntas','evaluacion_opciones','evaluacion_intentos','evaluacion_respuestas','foros_evaluables','foro_respuestas','home_page_config','certificado_plantillas'] loop
  execute format('alter table public.%I enable row level security',t);
  execute format('revoke all on public.%I from anon,authenticated',t);
  execute format('grant select,insert,update,delete on public.%I to service_role',t);
 end loop;
end $$;
grant usage,select on all sequences in schema public to service_role;
notify pgrst,'reload schema';
