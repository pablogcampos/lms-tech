begin;
-- LMS AN Academy - roles, autenticacion y usuario administrador inicial.
-- Ejecutar en Supabase SQL Editor.

create table if not exists public.roles (
  id bigserial primary key,
  nombre text not null unique,
  descripcion text,
  created_at timestamptz not null default now()
);

create table if not exists public.usuarios (
  id bigserial primary key,
  "DNI" text,
  "Nombres" text,
  "Correo" text,
  "Cargo" text,
  U&"Campa\00F1a" text,
  "Supervisor" text,
  "Estado" text not null default 'Activo',
  fecha_ingreso date,
  created_at timestamptz not null default now(),
  usuario text,
  password_hash text,
  tipo_plan text not null default 'Gratuito' check (tipo_plan in ('Gratuito', 'Pagado')),
  rol_id bigint references public.roles(id)
);

alter table public.usuarios
  add column if not exists usuario text,
  add column if not exists password_hash text,
  add column if not exists tipo_plan text not null default 'Gratuito',
  add column if not exists rol_id bigint references public.roles(id);

create unique index if not exists usuarios_usuario_unique
on public.usuarios (lower(usuario))
where usuario is not null;

create unique index if not exists usuarios_correo_unique
on public.usuarios (lower("Correo"))
where "Correo" is not null;


-- Estructura academica del LMS AN Academy.
-- Ejecutar una vez en Supabase SQL Editor.

create table if not exists public.cursos (
  id bigserial primary key,
  nombre text not null,
  descripcion_corta text,
  descripcion_completa text,
  imagen_portada_url text,
  categoria text,
  campana_area text,
  duracion_estimada_min integer not null default 0 check (duracion_estimada_min >= 0),
  modulos_planificados integer not null default 0 check (modulos_planificados >= 0),
  pasos_planificados integer not null default 0 check (pasos_planificados >= 0),
  es_gratis boolean not null default false,
  estado text not null default 'Borrador' check (estado in ('Borrador', 'Publicado', 'Inactivo')),
  creado_por bigint references public.usuarios(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.modulos (
  id bigserial primary key,
  curso_id bigint not null references public.cursos(id) on delete cascade,
  nombre text not null,
  descripcion text,
  orden integer not null default 1 check (orden > 0),
  estado text not null default 'Borrador' check (estado in ('Borrador', 'Publicado', 'Inactivo')),
  duracion_estimada_min integer not null default 0 check (duracion_estimada_min >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (curso_id, orden)
);

create table if not exists public.lecciones (
  id bigserial primary key,
  modulo_id bigint not null references public.modulos(id) on delete cascade,
  titulo text not null,
  descripcion text,
  tipo_contenido text not null default 'Texto' check (tipo_contenido in ('Texto', 'URL', 'HTML', 'Archivo', 'Video', 'Evaluacion')),
  contenido_texto text,
  contenido_html text,
  url_externa text,
  tipo_url text,
  abrir_nueva_pestana boolean not null default true,
  mostrar_embebido boolean not null default false,
  orden integer not null default 1 check (orden > 0),
  estado text not null default 'Borrador' check (estado in ('Borrador', 'Publicado', 'Inactivo')),
  tiempo_estimado_min integer not null default 0 check (tiempo_estimado_min >= 0),
  requisito_avance text not null default 'Libre' check (requisito_avance in ('Libre', 'Secuencial', 'Obligatorio')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (modulo_id, orden)
);

create table if not exists public.recursos (
  id bigserial primary key,
  curso_id bigint references public.cursos(id) on delete cascade,
  modulo_id bigint references public.modulos(id) on delete cascade,
  leccion_id bigint not null references public.lecciones(id) on delete cascade,
  nombre_original text not null,
  nombre_interno text not null,
  tipo_archivo text,
  tamano_bytes bigint not null default 0,
  url text not null,
  storage_path text,
  subido_por bigint references public.usuarios(id),
  created_at timestamptz not null default now()
);

create table if not exists public.progreso_lecciones (
  id bigserial primary key,
  usuario_id bigint not null references public.usuarios(id) on delete cascade,
  leccion_id bigint not null references public.lecciones(id) on delete cascade,
  completado boolean not null default false,
  completado_at timestamptz,
  updated_at timestamptz not null default now(),
  unique (usuario_id, leccion_id)
);

create index if not exists cursos_estado_idx on public.cursos(estado);
create index if not exists modulos_curso_orden_idx on public.modulos(curso_id, orden);
create index if not exists lecciones_modulo_orden_idx on public.lecciones(modulo_id, orden);
create index if not exists recursos_leccion_idx on public.recursos(leccion_id);

insert into storage.buckets (id, name, public, file_size_limit)
values ('lms-recursos', 'lms-recursos', true, 52428800)
on conflict (id) do update
set public = excluded.public,
    file_size_limit = excluded.file_size_limit;

-- Compatibilidad para proyectos que ya tenian tablas cursos/modulos/lecciones.
-- No elimina registros existentes. Ejecutar en Supabase SQL Editor.

create table if not exists public.cursos (id bigserial primary key);
alter table public.cursos
  add column if not exists nombre text,
  add column if not exists descripcion_corta text,
  add column if not exists descripcion_completa text,
  add column if not exists imagen_portada_url text,
  add column if not exists categoria text,
  add column if not exists campana_area text,
  add column if not exists duracion_estimada_min integer default 0,
  add column if not exists modulos_planificados integer default 0,
  add column if not exists pasos_planificados integer default 0,
  add column if not exists es_gratis boolean not null default false,
  add column if not exists estado text default 'Borrador',
  add column if not exists creado_por bigint,
  add column if not exists created_at timestamptz default now(),
  add column if not exists updated_at timestamptz default now();

create table if not exists public.modulos (id bigserial primary key);
alter table public.modulos
  add column if not exists curso_id bigint,
  add column if not exists nombre text,
  add column if not exists descripcion text,
  add column if not exists orden integer default 1,
  add column if not exists estado text default 'Borrador',
  add column if not exists duracion_estimada_min integer default 0,
  add column if not exists created_at timestamptz default now(),
  add column if not exists updated_at timestamptz default now();

create table if not exists public.lecciones (id bigserial primary key);
alter table public.lecciones
  add column if not exists modulo_id bigint,
  add column if not exists titulo text,
  add column if not exists descripcion text,
  add column if not exists tipo_contenido text default 'Texto',
  add column if not exists contenido_texto text,
  add column if not exists contenido_html text,
  add column if not exists url_externa text,
  add column if not exists tipo_url text,
  add column if not exists abrir_nueva_pestana boolean default true,
  add column if not exists mostrar_embebido boolean default false,
  add column if not exists orden integer default 1,
  add column if not exists estado text default 'Borrador',
  add column if not exists tiempo_estimado_min integer default 0,
  add column if not exists requisito_avance text default 'Libre',
  add column if not exists created_at timestamptz default now(),
  add column if not exists updated_at timestamptz default now();

create table if not exists public.recursos (
  id bigserial primary key,
  curso_id bigint,
  modulo_id bigint,
  leccion_id bigint,
  nombre_original text,
  nombre_interno text,
  tipo_archivo text,
  tamano_bytes bigint default 0,
  url text,
  storage_path text,
  subido_por bigint,
  created_at timestamptz default now()
);

create table if not exists public.progreso_lecciones (
  id bigserial primary key,
  usuario_id bigint,
  leccion_id bigint,
  completado boolean default false,
  completado_at timestamptz,
  updated_at timestamptz default now()
);

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'cursos_creado_por_fkey') then
    alter table public.cursos add constraint cursos_creado_por_fkey foreign key (creado_por) references public.usuarios(id) on delete set null;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'modulos_curso_id_fkey') then
    alter table public.modulos add constraint modulos_curso_id_fkey foreign key (curso_id) references public.cursos(id) on delete cascade;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'lecciones_modulo_id_fkey') then
    alter table public.lecciones add constraint lecciones_modulo_id_fkey foreign key (modulo_id) references public.modulos(id) on delete cascade;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'recursos_curso_id_fkey') then
    alter table public.recursos add constraint recursos_curso_id_fkey foreign key (curso_id) references public.cursos(id) on delete cascade;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'recursos_modulo_id_fkey') then
    alter table public.recursos add constraint recursos_modulo_id_fkey foreign key (modulo_id) references public.modulos(id) on delete cascade;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'recursos_leccion_id_fkey') then
    alter table public.recursos add constraint recursos_leccion_id_fkey foreign key (leccion_id) references public.lecciones(id) on delete cascade;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'recursos_subido_por_fkey') then
    alter table public.recursos add constraint recursos_subido_por_fkey foreign key (subido_por) references public.usuarios(id) on delete set null;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'progreso_lecciones_usuario_id_fkey') then
    alter table public.progreso_lecciones add constraint progreso_lecciones_usuario_id_fkey foreign key (usuario_id) references public.usuarios(id) on delete cascade;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'progreso_lecciones_leccion_id_fkey') then
    alter table public.progreso_lecciones add constraint progreso_lecciones_leccion_id_fkey foreign key (leccion_id) references public.lecciones(id) on delete cascade;
  end if;
end $$;

create index if not exists cursos_estado_idx on public.cursos(estado);
create index if not exists modulos_curso_orden_idx on public.modulos(curso_id, orden);
create index if not exists lecciones_modulo_orden_idx on public.lecciones(modulo_id, orden);
create index if not exists recursos_leccion_idx on public.recursos(leccion_id);
create unique index if not exists progreso_usuario_leccion_unique on public.progreso_lecciones(usuario_id, leccion_id);

insert into storage.buckets (id, name, public, file_size_limit)
values ('lms-recursos', 'lms-recursos', true, 52428800)
on conflict (id) do update
set public = excluded.public,
    file_size_limit = excluded.file_size_limit;

notify pgrst, 'reload schema';

-- Agrega el tipo de plan a usuarios existentes y nuevos.
-- Ejecutar una vez en Supabase SQL Editor.

alter table public.usuarios
  add column if not exists tipo_plan text not null default 'Gratuito';

update public.usuarios
set tipo_plan = 'Gratuito'
where tipo_plan is null or tipo_plan not in ('Gratuito', 'Pagado');

alter table public.usuarios
  drop constraint if exists usuarios_tipo_plan_check;

alter table public.usuarios
  add constraint usuarios_tipo_plan_check
  check (tipo_plan in ('Gratuito', 'Pagado'));

notify pgrst, 'reload schema';

-- Asignaciones de cursos y certificados del rol Estudiante.
-- Ejecutar una vez en Supabase SQL Editor.

create table if not exists public.curso_asignaciones (
  id bigserial primary key,
  usuario_id bigint not null references public.usuarios(id) on delete cascade,
  curso_id bigint not null references public.cursos(id) on delete cascade,
  asignado_por bigint references public.usuarios(id) on delete set null,
  estado text not null default 'Asignado' check (estado in ('Asignado', 'Completado', 'Cancelado')),
  assigned_at timestamptz not null default now(),
  unique (usuario_id, curso_id)
);

create table if not exists public.certificados (
  id bigserial primary key,
  usuario_id bigint not null references public.usuarios(id) on delete cascade,
  curso_id bigint not null references public.cursos(id) on delete cascade,
  codigo text not null unique,
  emitido_at timestamptz not null default now(),
  unique (usuario_id, curso_id)
);

create index if not exists curso_asignaciones_usuario_idx on public.curso_asignaciones(usuario_id);
create index if not exists certificados_usuario_idx on public.certificados(usuario_id);

notify pgrst, 'reload schema';

-- Modulo incremental de evaluaciones y foros evaluables.
-- Ejecutar una vez en Supabase SQL Editor despues de 005_asignaciones_estudiante.sql.

create table if not exists public.evaluaciones (
  id bigserial primary key,
  curso_id bigint not null references public.cursos(id) on delete cascade,
  modulo_id bigint references public.modulos(id) on delete cascade,
  leccion_id bigint references public.lecciones(id) on delete set null,
  titulo text not null,
  descripcion text,
  ubicacion text not null default 'FinModulo' check (ubicacion in ('DespuesPaso','FinModulo','FinCurso')),
  estado text not null default 'Borrador' check (estado in ('Borrador','Publicada','Cerrada')),
  fecha_inicio timestamptz,
  fecha_limite timestamptz,
  tiempo_limite_min integer,
  intentos_permitidos integer not null default 1 check (intentos_permitidos > 0),
  puntaje_minimo numeric(6,2) not null default 70 check (puntaje_minimo between 0 and 100),
  mostrar_resultado boolean not null default true,
  mostrar_correctas boolean not null default false,
  permitir_retroalimentacion boolean not null default true,
  preguntas_aleatorias boolean not null default false,
  alternativas_aleatorias boolean not null default false,
  obligatoria boolean not null default false,
  bloquea_avance boolean not null default false,
  condicion_desbloqueo text not null default 'Responder' check (condicion_desbloqueo in ('Responder','Aprobar','CalificacionManual','PuntajeMinimo')),
  permitir_reintentos boolean not null default true,
  mensaje_bloqueo text,
  creado_por bigint references public.usuarios(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Compatibilidad con una tabla evaluaciones creada por una version anterior.
-- CREATE TABLE IF NOT EXISTS conserva la tabla antigua, pero no agrega columnas.
alter table public.evaluaciones
  add column if not exists curso_id bigint,
  add column if not exists modulo_id bigint,
  add column if not exists leccion_id bigint,
  add column if not exists titulo text,
  add column if not exists descripcion text,
  add column if not exists ubicacion text default 'FinModulo',
  add column if not exists estado text default 'Borrador',
  add column if not exists fecha_inicio timestamptz,
  add column if not exists fecha_limite timestamptz,
  add column if not exists tiempo_limite_min integer,
  add column if not exists intentos_permitidos integer default 1,
  add column if not exists puntaje_minimo numeric(6,2) default 70,
  add column if not exists mostrar_resultado boolean default true,
  add column if not exists mostrar_correctas boolean default false,
  add column if not exists permitir_retroalimentacion boolean default true,
  add column if not exists preguntas_aleatorias boolean default false,
  add column if not exists alternativas_aleatorias boolean default false,
  add column if not exists obligatoria boolean default false,
  add column if not exists bloquea_avance boolean default false,
  add column if not exists condicion_desbloqueo text default 'Responder',
  add column if not exists permitir_reintentos boolean default true,
  add column if not exists mensaje_bloqueo text,
  add column if not exists creado_por bigint,
  add column if not exists created_at timestamptz default now(),
  add column if not exists updated_at timestamptz default now();

create table if not exists public.evaluacion_preguntas (
  id bigserial primary key,
  evaluacion_id bigint not null references public.evaluaciones(id) on delete cascade,
  enunciado text not null,
  tipo text not null check (tipo in ('OpcionUnica','OpcionMultiple','VerdaderoFalso','TextoCorto','TextoLargo')),
  puntaje numeric(8,2) not null default 1 check (puntaje >= 0),
  explicacion text,
  criterios_evaluacion text,
  guia_instructor text,
  calificacion_parcial boolean not null default false,
  orden integer not null default 1,
  activo boolean not null default true,
  created_at timestamptz not null default now(),
  unique (evaluacion_id, orden)
);

alter table public.evaluacion_preguntas
  add column if not exists evaluacion_id bigint,
  add column if not exists enunciado text,
  add column if not exists tipo text default 'TextoCorto',
  add column if not exists puntaje numeric(8,2) default 1,
  add column if not exists explicacion text,
  add column if not exists criterios_evaluacion text,
  add column if not exists guia_instructor text,
  add column if not exists calificacion_parcial boolean default false,
  add column if not exists orden integer default 1,
  add column if not exists activo boolean default true,
  add column if not exists created_at timestamptz default now();

create table if not exists public.evaluacion_opciones (
  id bigserial primary key,
  pregunta_id bigint not null references public.evaluacion_preguntas(id) on delete cascade,
  texto text not null,
  es_correcta boolean not null default false,
  orden integer not null default 1,
  unique (pregunta_id, orden)
);

alter table public.evaluacion_opciones
  add column if not exists pregunta_id bigint,
  add column if not exists texto text,
  add column if not exists es_correcta boolean default false,
  add column if not exists orden integer default 1;

create table if not exists public.evaluacion_intentos (
  id bigserial primary key,
  evaluacion_id bigint not null references public.evaluaciones(id) on delete cascade,
  usuario_id bigint not null references public.usuarios(id) on delete cascade,
  numero_intento integer not null,
  estado text not null default 'EnProgreso' check (estado in ('EnProgreso','Enviado','PendienteCalificacion','Aprobado','Desaprobado')),
  puntaje_obtenido numeric(10,2) not null default 0,
  puntaje_total numeric(10,2) not null default 0,
  porcentaje numeric(6,2) not null default 0,
  iniciado_at timestamptz not null default now(),
  enviado_at timestamptz,
  calificado_at timestamptz,
  unique (evaluacion_id, usuario_id, numero_intento)
);

alter table public.evaluacion_intentos
  add column if not exists evaluacion_id bigint,
  add column if not exists usuario_id bigint,
  add column if not exists numero_intento integer default 1,
  add column if not exists estado text default 'EnProgreso',
  add column if not exists puntaje_obtenido numeric(10,2) default 0,
  add column if not exists puntaje_total numeric(10,2) default 0,
  add column if not exists porcentaje numeric(6,2) default 0,
  add column if not exists iniciado_at timestamptz default now(),
  add column if not exists enviado_at timestamptz,
  add column if not exists calificado_at timestamptz;

create table if not exists public.evaluacion_respuestas (
  id bigserial primary key,
  intento_id bigint not null references public.evaluacion_intentos(id) on delete cascade,
  pregunta_id bigint not null references public.evaluacion_preguntas(id) on delete cascade,
  opcion_id bigint references public.evaluacion_opciones(id) on delete set null,
  opciones_ids jsonb,
  respuesta_texto text,
  puntaje_obtenido numeric(8,2),
  correcta boolean,
  requiere_revision boolean not null default false,
  retroalimentacion text,
  calificado_por bigint references public.usuarios(id) on delete set null,
  calificado_at timestamptz,
  unique (intento_id, pregunta_id)
);

alter table public.evaluacion_respuestas
  add column if not exists intento_id bigint,
  add column if not exists pregunta_id bigint,
  add column if not exists opcion_id bigint,
  add column if not exists opciones_ids jsonb,
  add column if not exists respuesta_texto text,
  add column if not exists puntaje_obtenido numeric(8,2),
  add column if not exists correcta boolean,
  add column if not exists requiere_revision boolean default false,
  add column if not exists retroalimentacion text,
  add column if not exists calificado_por bigint,
  add column if not exists calificado_at timestamptz;

create table if not exists public.foros_evaluables (
  id bigserial primary key,
  curso_id bigint not null references public.cursos(id) on delete cascade,
  modulo_id bigint references public.modulos(id) on delete cascade,
  leccion_id bigint references public.lecciones(id) on delete set null,
  titulo text not null,
  descripcion text not null,
  instrucciones text,
  ubicacion text not null default 'FinModulo' check (ubicacion in ('DespuesPaso','FinModulo','FinCurso')),
  archivo_url text,
  archivo_nombre text,
  fecha_inicio timestamptz,
  fecha_limite timestamptz,
  estado text not null default 'Borrador' check (estado in ('Borrador','Publicado','Cerrado')),
  visibilidad text not null default 'SoloInstructor' check (visibilidad in ('SoloInstructor','TodosEstudiantes')),
  obligatorio boolean not null default false,
  bloquea_avance boolean not null default false,
  condicion_desbloqueo text not null default 'Responder' check (condicion_desbloqueo in ('Responder','Calificacion','MinimoEstrellas')),
  minimo_estrellas integer not null default 1 check (minimo_estrellas between 1 and 5),
  mensaje_bloqueo text,
  creado_por bigint references public.usuarios(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.foros_evaluables
  add column if not exists curso_id bigint,
  add column if not exists modulo_id bigint,
  add column if not exists leccion_id bigint,
  add column if not exists titulo text,
  add column if not exists descripcion text,
  add column if not exists instrucciones text,
  add column if not exists ubicacion text default 'FinModulo',
  add column if not exists archivo_url text,
  add column if not exists archivo_nombre text,
  add column if not exists fecha_inicio timestamptz,
  add column if not exists fecha_limite timestamptz,
  add column if not exists estado text default 'Borrador',
  add column if not exists visibilidad text default 'SoloInstructor',
  add column if not exists obligatorio boolean default false,
  add column if not exists bloquea_avance boolean default false,
  add column if not exists condicion_desbloqueo text default 'Responder',
  add column if not exists minimo_estrellas integer default 1,
  add column if not exists mensaje_bloqueo text,
  add column if not exists creado_por bigint,
  add column if not exists created_at timestamptz default now(),
  add column if not exists updated_at timestamptz default now();

create table if not exists public.foro_respuestas (
  id bigserial primary key,
  foro_id bigint not null references public.foros_evaluables(id) on delete cascade,
  usuario_id bigint not null references public.usuarios(id) on delete cascade,
  texto text not null,
  archivo_url text,
  archivo_nombre text,
  estado text not null default 'Enviado' check (estado in ('Enviado','Revisado','Calificado')),
  estrellas integer check (estrellas between 1 and 5),
  retroalimentacion text,
  calificado_por bigint references public.usuarios(id) on delete set null,
  enviado_at timestamptz not null default now(),
  calificado_at timestamptz,
  unique (foro_id, usuario_id)
);

alter table public.foro_respuestas
  add column if not exists foro_id bigint,
  add column if not exists usuario_id bigint,
  add column if not exists texto text,
  add column if not exists archivo_url text,
  add column if not exists archivo_nombre text,
  add column if not exists estado text default 'Enviado',
  add column if not exists estrellas integer,
  add column if not exists retroalimentacion text,
  add column if not exists calificado_por bigint,
  add column if not exists enviado_at timestamptz default now(),
  add column if not exists calificado_at timestamptz;

create index if not exists evaluaciones_curso_idx on public.evaluaciones(curso_id, estado);
create index if not exists preguntas_evaluacion_idx on public.evaluacion_preguntas(evaluacion_id, orden);
create index if not exists intentos_usuario_idx on public.evaluacion_intentos(usuario_id, evaluacion_id);
create index if not exists foros_curso_idx on public.foros_evaluables(curso_id, estado);
create index if not exists foro_respuestas_usuario_idx on public.foro_respuestas(usuario_id, foro_id);

notify pgrst, 'reload schema';

-- Integra evaluaciones existentes en el orden de pasos de cada modulo.
-- Ejecutar una vez despues de 006_evaluaciones_foros.sql.

alter table public.evaluaciones
  add column if not exists orden integer;

-- Conserva el orden de los pasos y agrega las evaluaciones existentes al final.
with ranked as (
  select e.id,
         coalesce((select max(l.orden) from public.lecciones l where l.modulo_id = e.modulo_id), 0)
           + row_number() over (partition by e.modulo_id order by e.created_at nulls last, e.id) as nuevo_orden
  from public.evaluaciones e
  where e.modulo_id is not null and e.orden is null
)
update public.evaluaciones e
set orden = ranked.nuevo_orden
from ranked
where e.id = ranked.id;

create index if not exists evaluaciones_modulo_orden_idx
  on public.evaluaciones(modulo_id, orden);

notify pgrst, 'reload schema';

-- Integra los foros existentes en el orden unico de cada modulo.
-- Ejecutar una vez despues de 007_integracion_evaluaciones_modulos.sql.

alter table public.foros_evaluables
  add column if not exists orden integer;

-- Coloca los foros existentes despues de pasos y evaluaciones ya ordenados.
with ranked as (
  select f.id,
         greatest(
           coalesce((select max(l.orden) from public.lecciones l where l.modulo_id = f.modulo_id), 0),
           coalesce((select max(e.orden) from public.evaluaciones e where e.modulo_id = f.modulo_id), 0)
         ) + row_number() over (partition by f.modulo_id order by f.created_at nulls last, f.id) as nuevo_orden
  from public.foros_evaluables f
  where f.modulo_id is not null and f.orden is null
)
update public.foros_evaluables f
set orden = ranked.nuevo_orden
from ranked
where f.id = ranked.id;

create index if not exists foros_modulo_orden_idx
  on public.foros_evaluables(modulo_id, orden);

notify pgrst, 'reload schema';

-- Compatibilidad para certificados del rol Estudiante.
-- Ejecutar una vez si Supabase muestra errores por columnas faltantes en certificados.

alter table public.certificados
  add column if not exists codigo text,
  add column if not exists emitido_at timestamptz not null default now();

update public.certificados
set codigo = concat(
  'IALS-',
  usuario_id,
  '-',
  curso_id,
  '-',
  upper(substr(md5(usuario_id::text || ':' || curso_id::text), 1, 8))
)
where codigo is null;

create unique index if not exists certificados_usuario_curso_unique
  on public.certificados(usuario_id, curso_id);

create unique index if not exists certificados_codigo_unique
  on public.certificados(codigo)
  where codigo is not null;

notify pgrst, 'reload schema';

-- Configuracion editable de la pagina inicial publica del LMS.
-- Ejecutar una vez en Supabase SQL Editor.

create table if not exists public.home_page_config (
  id text primary key default 'principal',
  config jsonb not null default '{}'::jsonb,
  published_config jsonb,
  updated_by bigint references public.usuarios(id) on delete set null,
  updated_at timestamptz not null default now(),
  published_by bigint references public.usuarios(id) on delete set null,
  published_at timestamptz
);

notify pgrst, 'reload schema';

-- Marca de cursos gratuitos para el catalogo publico.
-- Ejecutar una vez en Supabase SQL Editor.

alter table public.cursos
  add column if not exists es_gratis boolean not null default false;

update public.cursos
set es_gratis = false
where es_gratis is null;

notify pgrst, 'reload schema';

-- Campos simplificados para cursos y plantillas de certificados.
-- Ejecutar una vez en Supabase SQL Editor.

alter table public.cursos
  add column if not exists modulos_planificados integer not null default 0,
  add column if not exists pasos_planificados integer not null default 0;

create table if not exists public.certificado_plantillas (
  id bigserial primary key,
  nombre text not null,
  descripcion text,
  curso_id bigint references public.cursos(id) on delete set null,
  titulo text not null,
  subtitulo text,
  cuerpo text,
  firma_nombre text,
  firma_cargo text,
  color_principal text not null default '#00d8ff',
  fondo_url text,
  activo boolean not null default true,
  creado_por bigint references public.usuarios(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists certificado_plantillas_curso_idx
  on public.certificado_plantillas(curso_id);

create index if not exists certificado_plantillas_activo_idx
  on public.certificado_plantillas(activo);

notify pgrst, 'reload schema';

-- Agrega celular para registros publicos de cursos gratis.
-- Ejecutar una vez en Supabase SQL Editor.

alter table public.usuarios
  add column if not exists "Celular" text;

notify pgrst, 'reload schema';

-- Ejecutar una vez en Supabase SQL Editor.
-- Permite exigir cambio de clave en el primer inicio de usuarios creados desde cursos gratis.

alter table public.usuarios
  add column if not exists requiere_cambio_password boolean not null default false;

notify pgrst, 'reload schema';

-- Apply before using tutor fields with Supabase; existing rows keep optional defaults.
alter table public.lecciones add column if not exists tutor_lite jsonb;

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

commit;
