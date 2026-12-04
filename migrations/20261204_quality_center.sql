-- Additive migration. Run once in staging before production.
begin;
insert into public.roles(nombre,descripcion) values
 ('Calidad','Personal interno de Calidad'),('Supervisor','Supervisor operativo'),('Asesor','Asesor operativo')
 on conflict(nombre) do nothing;
create table if not exists public.quality_campaigns (
 id uuid primary key default gen_random_uuid(), name text not null unique,
 sla_seconds integer not null default 60 check(sla_seconds between 1 and 86400), active boolean not null default true
);
create table if not exists public.quality_supervisors (
 id uuid primary key default gen_random_uuid(), name text not null unique, active boolean not null default true
);
create table if not exists public.quality_advisors (
 id uuid primary key default gen_random_uuid(), identifier text not null unique, name text not null,
 campaign_id uuid not null references public.quality_campaigns(id), supervisor_id uuid not null references public.quality_supervisors(id),
 active boolean not null default true
);
create table if not exists public.quality_members (
 user_id bigint primary key references public.usuarios(id), role text not null check(role in ('Calidad','Supervisor','Asesor')),
 supervisor_id uuid references public.quality_supervisors(id), advisor_id uuid references public.quality_advisors(id), active boolean not null default true,
 check(role<>'Supervisor' or supervisor_id is not null), check(role<>'Asesor' or advisor_id is not null)
);
create unique index if not exists quality_advisor_identifier_ci on public.quality_advisors(lower(identifier));
create unique index if not exists quality_campaign_name_ci on public.quality_campaigns(lower(name));
create unique index if not exists quality_supervisor_name_ci on public.quality_supervisors(lower(name));
create table if not exists public.quality_templates (
 id bigint generated always as identity primary key, body text not null, created_by bigint not null references public.usuarios(id), created_at timestamptz not null default now()
);
create table if not exists public.quality_settings (
 id integer primary key check(id=1), recurrence integer not null default 2 check(recurrence between 2 and 100),
 retention_note text not null default 'Conservar hasta aprobación de la política corporativa de retención.'
);
insert into public.quality_settings(id) values(1) on conflict do nothing;
create table if not exists public.quality_types (name text primary key, enabled boolean not null default false);
insert into public.quality_types(name,enabled) values ('Incumplimiento de SLA',true),('Abandono de lead',false),('Gestión comercial incorrecta',false),('Error de tipificación',false),('Error crítico de calidad',false),('Incumplimiento de procedimiento',false),('Otros',false) on conflict do nothing;
create sequence if not exists public.quality_alert_code;
create table if not exists public.quality_alerts (
 id uuid primary key default gen_random_uuid(), code text not null unique default ('CAL-'||lpad(nextval('public.quality_alert_code')::text,8,'0')),
 request_key uuid not null, request_hash text not null, auditor_id bigint not null references public.usuarios(id), auditor_name text not null,
 campaign_id uuid not null references public.quality_campaigns(id), campaign_name text not null,
 supervisor_id uuid not null references public.quality_supervisors(id), supervisor_name text not null,
 advisor_id uuid not null references public.quality_advisors(id), advisor_name text not null,
 lead_id text not null, type text not null default 'Incumplimiento de SLA' check(type='Incumplimiento de SLA'),
 search_text text generated always as (lower(code||' '||lead_id||' '||advisor_name)) stored,
 assigned_at timestamptz not null, responded_at timestamptz, detected_at timestamptz not null, unanswered boolean not null,
 sla_seconds integer not null check(sla_seconds>0), elapsed_seconds numeric not null, excess_seconds numeric not null check(excess_seconds>0),
 observation text not null, message text not null, template_id bigint references public.quality_templates(id),
 state text not null default 'Pendiente' check(state in ('Pendiente','En gestión','Regularizado','Cerrado')),
 version integer not null default 1, created_at timestamptz not null default now(),
 lima_hour integer generated always as (extract(hour from created_at at time zone 'America/Lima')) stored,
 regularized_at timestamptz, closed_at timestamptz,
 effective_response_at timestamptz,
 unique(auditor_id,request_key), unique(campaign_id,lead_id,assigned_at),
 check(detected_at>=assigned_at), check((unanswered and responded_at is null) or (not unanswered and responded_at between assigned_at and detected_at)),
 check(elapsed_seconds=extract(epoch from (coalesce(responded_at,detected_at)-assigned_at))),
 check(excess_seconds=elapsed_seconds-sla_seconds),
 check(regularized_at is null or regularized_at>=created_at), check(closed_at is null or closed_at>=regularized_at)
);
create index if not exists quality_alert_date on public.quality_alerts(created_at desc);
create index if not exists quality_alert_supervisor on public.quality_alerts(supervisor_id,created_at desc);
create index if not exists quality_alert_advisor on public.quality_alerts(advisor_id,created_at desc);
create index if not exists quality_alert_campaign on public.quality_alerts(campaign_id,created_at desc);
create index if not exists quality_alert_state on public.quality_alerts(state,created_at desc);
create table if not exists public.quality_events (
 id uuid primary key default gen_random_uuid(), alert_id uuid not null references public.quality_alerts(id), actor_id bigint not null references public.usuarios(id),
 actor_name text not null, state text not null, comment text not null, action text not null default '', responsible text not null default '',
 regularized_at timestamptz, effective_response_at timestamptz, created_at timestamptz not null default now()
);
create index if not exists quality_events_alert on public.quality_events(alert_id,created_at);
create table if not exists public.quality_evidence (
 id uuid primary key default gen_random_uuid(), alert_id uuid not null references public.quality_alerts(id), event_id uuid references public.quality_events(id),
 content bytea not null check(octet_length(content) between 1 and 8388608), mime text not null default 'image/png' check(mime='image/png'),
 filename text not null, created_at timestamptz not null default now()
);
create index if not exists quality_evidence_alert on public.quality_evidence(alert_id);
create table if not exists public.quality_access_log (
 id bigint generated always as identity primary key, actor_id bigint not null references public.usuarios(id), action text not null,
 resource text not null, created_at timestamptz not null default now()
);
-- All data is API-only. LMS browser clients must never query these tables directly.
do $$ declare t text; begin
 foreach t in array array['campaigns','supervisors','advisors','members','templates','settings','types','alerts','events','evidence','access_log'] loop
 execute format('alter table public.quality_%I enable row level security',t);
 execute format('revoke all on public.quality_%I from anon, authenticated',t);
 execute format('grant all on public.quality_%I to service_role',t);
 end loop;
end $$;
grant usage,select on sequence public.quality_alert_code,public.quality_templates_id_seq,public.quality_access_log_id_seq to service_role;

create or replace function public.quality_create_alert(p_alert jsonb,p_evidence jsonb) returns jsonb
language plpgsql set search_path=public as $$
declare old quality_alerts; row quality_alerts; image jsonb;
begin
 perform pg_advisory_xact_lock(hashtextextended(concat(p_alert->>'auditor_id',':',p_alert->>'request_key'),0));
 select * into old from quality_alerts where auditor_id=(p_alert->>'auditor_id')::bigint and request_key=(p_alert->>'request_key')::uuid;
 if found then
   if old.request_hash<>p_alert->>'request_hash' then raise exception 'Idempotency conflict' using errcode='23505'; end if;
   return jsonb_build_object('id',old.id,'duplicate',true);
 end if;
 perform pg_advisory_xact_lock(hashtextextended(concat(p_alert->>'campaign_id',':',p_alert->>'lead_id',':',p_alert->>'assigned_at'),0));
 select * into old from quality_alerts where campaign_id=(p_alert->>'campaign_id')::uuid and lead_id=p_alert->>'lead_id' and assigned_at=(p_alert->>'assigned_at')::timestamptz;
 if found then return jsonb_build_object('id',old.id,'duplicate',true); end if;
 if jsonb_array_length(p_evidence) not between 1 and 5 then raise exception 'Evidence required'; end if;
 row:=jsonb_populate_record(null::quality_alerts,p_alert);
 insert into quality_alerts(request_key,request_hash,auditor_id,auditor_name,campaign_id,campaign_name,supervisor_id,supervisor_name,advisor_id,advisor_name,lead_id,assigned_at,responded_at,detected_at,unanswered,sla_seconds,elapsed_seconds,excess_seconds,observation,message,template_id)
 values(row.request_key,row.request_hash,row.auditor_id,row.auditor_name,row.campaign_id,row.campaign_name,row.supervisor_id,row.supervisor_name,row.advisor_id,row.advisor_name,row.lead_id,row.assigned_at,row.responded_at,row.detected_at,row.unanswered,row.sla_seconds,row.elapsed_seconds,row.excess_seconds,row.observation,row.message,row.template_id) returning * into row;
 for image in select * from jsonb_array_elements(p_evidence) loop
 insert into quality_evidence(alert_id,content,filename) values(row.id,decode(image->>'data','base64'),image->>'filename');
 end loop;
 insert into quality_events(alert_id,actor_id,actor_name,state,comment) values(row.id,row.auditor_id,row.auditor_name,'Pendiente','Alerta registrada');
 return jsonb_build_object('id',row.id,'duplicate',false);
end $$;
create or replace function public.quality_followup(p_id uuid,p_version integer,p_actor bigint,p_name text,p_role text,p_data jsonb,p_evidence jsonb) returns uuid
language plpgsql set search_path=public as $$
declare a quality_alerts; target text:=p_data->>'state'; event uuid; image jsonb; regularized timestamptz;
begin
 select * into a from quality_alerts where id=p_id for update;
 if not found then raise exception 'Not found'; end if;
 if a.version<>p_version then raise exception 'Version conflict' using errcode='40001'; end if;
 if p_role not in ('Administrador','Calidad','Supervisor') then raise exception 'Forbidden'; end if;
 if target<>a.state and not ((a.state in ('Pendiente','En gestión') and target='Regularizado') or (a.state='Pendiente' and target='En gestión') or (a.state='Regularizado' and target='Cerrado' and p_role in ('Administrador','Calidad'))) then raise exception 'Invalid transition'; end if;
 regularized:=nullif(p_data->>'regularized_at','')::timestamptz;
 if target='Regularizado' and a.state<>target and (regularized is null or regularized<a.created_at or regularized>now()+interval '1 minute' or coalesce(p_data->>'action','')='') then raise exception 'Invalid regularization'; end if;
 insert into quality_events(alert_id,actor_id,actor_name,state,comment,action,responsible,regularized_at,effective_response_at)
 values(p_id,p_actor,p_name,target,p_data->>'comment',p_data->>'action',p_data->>'responsible',regularized,nullif(p_data->>'effective_response_at','')::timestamptz) returning id into event;
 if jsonb_array_length(p_evidence)>5 then raise exception 'Too many images'; end if;
 for image in select * from jsonb_array_elements(p_evidence) loop
 insert into quality_evidence(alert_id,event_id,content,filename) values(p_id,event,decode(image->>'data','base64'),image->>'filename');
 end loop;
 update quality_alerts set state=target,version=version+1,
 regularized_at=case when target='Regularizado' and a.state<>target then regularized else a.regularized_at end,
 effective_response_at=coalesce(a.effective_response_at,nullif(p_data->>'effective_response_at','')::timestamptz),
 closed_at=case when target='Cerrado' and a.state<>target then now() else a.closed_at end where id=p_id;
 return p_id;
end $$;
revoke all on function public.quality_create_alert(jsonb,jsonb),public.quality_followup(uuid,integer,bigint,text,text,jsonb,jsonb) from public,anon,authenticated;
grant execute on function public.quality_create_alert(jsonb,jsonb),public.quality_followup(uuid,integer,bigint,text,text,jsonb,jsonb) to service_role;
commit;
