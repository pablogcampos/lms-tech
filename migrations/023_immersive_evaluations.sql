alter table public.evaluaciones
  add column if not exists modalidad text not null default 'Tradicional',
  add column if not exists retroalimentacion_momento text not null default 'AlFinal';
alter table public.evaluacion_preguntas add column if not exists recurso_url text;

create table if not exists public.evaluacion_feedback_ia (
  id bigserial primary key,
  evaluacion_id bigint not null references public.evaluaciones(id) on delete cascade,
  pregunta_orden integer not null,
  opcion_orden integer not null,
  source_hash text not null,
  contenido jsonb not null,
  estado text not null default 'Borrador' check (estado in ('Borrador','Aprobada')),
  aprobado_por bigint references public.usuarios(id) on delete set null,
  aprobado_at timestamptz,
  updated_at timestamptz not null default now(),
  unique(evaluacion_id,pregunta_orden,opcion_orden)
);
alter table public.evaluacion_feedback_ia enable row level security;
revoke all on public.evaluacion_feedback_ia from anon, authenticated;
grant select,insert,update,delete on public.evaluacion_feedback_ia to service_role;
grant usage,select on sequence public.evaluacion_feedback_ia_id_seq to service_role;

create or replace function public.evaluacion_immersive_confirm(p_user_id bigint,p_evaluation_id bigint,p_attempt_id bigint,p_question_id bigint,p_option_id bigint,p_option_ids bigint[],p_text text)
returns public.evaluacion_respuestas language plpgsql security definer set search_path=public as $$
declare a public.evaluacion_intentos%rowtype; q public.evaluacion_preguntas%rowtype; r public.evaluacion_respuestas%rowtype; expected_id bigint; chosen bigint[]; correct_ids bigint[]; is_right boolean; requires_review boolean;
begin
  select * into a from public.evaluacion_intentos where id=p_attempt_id and evaluacion_id=p_evaluation_id and usuario_id=p_user_id for update;
  if not found or a.estado <> 'EnProgreso' then raise exception 'Intento no disponible'; end if;
  if not exists(select 1 from public.evaluaciones where id=p_evaluation_id and modalidad='Inmersiva' and estado='Publicada') then raise exception 'Evaluación inmersiva no disponible'; end if;
  if exists(select 1 from public.evaluaciones where id=p_evaluation_id and tiempo_limite_min > 0 and a.iniciado_at + (tiempo_limite_min || ' minutes')::interval < now()) then raise exception 'El tiempo de evaluación terminó'; end if;
  select id into expected_id from public.evaluacion_preguntas where evaluacion_id=p_evaluation_id and activo=true and id not in (select pregunta_id from public.evaluacion_respuestas where intento_id=p_attempt_id) order by orden,id limit 1;
  select * into r from public.evaluacion_respuestas where intento_id=p_attempt_id and pregunta_id=p_question_id;
  if found then return r; end if;
  if expected_id is distinct from p_question_id then raise exception 'Confirma las preguntas en orden'; end if;
  select * into q from public.evaluacion_preguntas where id=p_question_id and evaluacion_id=p_evaluation_id and activo=true;
  if not found then raise exception 'Pregunta no disponible'; end if;
  requires_review := q.tipo in ('TextoCorto','TextoLargo');
  if requires_review then
    if length(trim(coalesce(p_text,'')))=0 or length(p_text)>10000 then raise exception 'Escribe una respuesta válida'; end if;
    chosen := array[]::bigint[]; is_right := null;
  else
    chosen := case when q.tipo='OpcionMultiple' then coalesce(p_option_ids,array[]::bigint[]) else array[p_option_id] end;
    if cardinality(chosen)=0 or array_position(chosen,null) is not null or cardinality(chosen)<>(select count(distinct value) from unnest(chosen) value) then raise exception 'Selecciona una respuesta válida'; end if;
    if exists(select 1 from unnest(chosen) value where not exists(select 1 from public.evaluacion_opciones where id=value and pregunta_id=q.id)) then raise exception 'La alternativa no pertenece a la pregunta'; end if;
    select coalesce(array_agg(id order by id),array[]::bigint[]) into correct_ids from public.evaluacion_opciones where pregunta_id=q.id and es_correcta=true;
    is_right := (select array_agg(value order by value) from unnest(chosen) value)=correct_ids;
  end if;
  insert into public.evaluacion_respuestas(intento_id,pregunta_id,opcion_id,opciones_ids,respuesta_texto,puntaje_obtenido,correcta,requiere_revision)
  values(p_attempt_id,q.id,case when q.tipo='OpcionMultiple' or requires_review then null else p_option_id end,case when q.tipo='OpcionMultiple' then to_jsonb(chosen) else null end,
    case when requires_review then trim(p_text) else (select string_agg(texto,'; ' order by orden) from public.evaluacion_opciones where id=any(chosen)) end,
    case when requires_review then null when is_right then q.puntaje else 0 end,is_right,requires_review) returning * into r;
  return r;
end $$;
revoke all on function public.evaluacion_immersive_confirm(bigint,bigint,bigint,bigint,bigint,bigint[],text) from public,anon,authenticated;
grant execute on function public.evaluacion_immersive_confirm(bigint,bigint,bigint,bigint,bigint,bigint[],text) to service_role;

create or replace function public.evaluacion_immersive_finish(p_user_id bigint,p_evaluation_id bigint,p_attempt_id bigint)
returns public.evaluacion_intentos language plpgsql security definer set search_path=public as $$
declare a public.evaluacion_intentos%rowtype;
begin
  select * into a from public.evaluacion_intentos where id=p_attempt_id and evaluacion_id=p_evaluation_id and usuario_id=p_user_id for update;
  if not found or a.estado <> 'EnProgreso' then raise exception 'Intento no disponible'; end if;
  if not exists(select 1 from public.evaluaciones where id=p_evaluation_id and modalidad='Inmersiva') then raise exception 'Evaluación no disponible'; end if;
  if (select count(*) from public.evaluacion_preguntas where evaluacion_id=p_evaluation_id and activo=true) <>
     (select count(*) from public.evaluacion_respuestas where intento_id=p_attempt_id)
     and not exists(select 1 from public.evaluaciones where id=p_evaluation_id and tiempo_limite_min > 0 and a.iniciado_at + (tiempo_limite_min || ' minutes')::interval < now()) then raise exception 'Confirma todas las preguntas'; end if;
  update public.evaluacion_intentos set estado='Enviado',enviado_at=now() where id=p_attempt_id returning * into a;
  return a;
end $$;
revoke all on function public.evaluacion_immersive_finish(bigint,bigint,bigint) from public,anon,authenticated;
grant execute on function public.evaluacion_immersive_finish(bigint,bigint,bigint) to service_role;
