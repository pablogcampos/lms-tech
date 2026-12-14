-- Additive identity and access migration. Run explicitly before deploying the application.
create table if not exists public.perfiles_laborales (
  id bigserial primary key,
  nombre text not null unique,
  activo boolean not null default true,
  created_at timestamptz not null default now()
);
insert into public.perfiles_laborales(nombre) values
  ('Asesor comercial'),('Formador'),('Monitor de calidad'),('Supervisor'),('Otro')
on conflict (nombre) do nothing;

create table if not exists public.lms_campanas (
  id bigserial primary key,
  nombre text not null unique,
  activo boolean not null default true
);
insert into public.lms_campanas(nombre)
select distinct trim("Campaña") from public.usuarios where nullif(trim("Campaña"),'') is not null
on conflict(nombre) do nothing;

alter table public.usuarios
  add column if not exists apellidos text,
  add column if not exists perfil_laboral_id bigint references public.perfiles_laborales(id),
  add column if not exists grupo text;

insert into public.roles(nombre,descripcion) values
  ('Trainer','Gestión académica de cursos asignados'),
  ('Moderador','Seguimiento y moderación de grupos asignados')
on conflict(nombre) do nothing;

create table if not exists public.usuario_roles (
  usuario_id bigint not null references public.usuarios(id) on delete cascade,
  rol_id bigint not null references public.roles(id),
  assigned_by bigint references public.usuarios(id),
  assigned_at timestamptz not null default now(),
  primary key(usuario_id,rol_id)
);
insert into public.usuario_roles(usuario_id,rol_id)
select id,rol_id from public.usuarios where rol_id is not null
on conflict do nothing;

create table if not exists public.lms_permisos (
  clave text primary key,
  modulo text not null,
  descripcion text not null
);
insert into public.lms_permisos(clave,modulo,descripcion) values
  ('courses.read','Cursos','Consultar cursos'),('courses.create','Cursos','Crear cursos'),
  ('courses.update','Cursos','Editar cursos'),('courses.publish','Cursos','Publicar cursos'),
  ('courses.delete','Cursos','Eliminar cursos'),('enrollments.manage','Cursos','Asignar estudiantes'),
  ('assessments.manage','Evaluaciones','Administrar evaluaciones'),
  ('assessments.read','Evaluaciones','Consultar evaluaciones'),('assessments.create','Evaluaciones','Crear evaluaciones'),
  ('assessments.update','Evaluaciones','Editar evaluaciones'),('assessments.publish','Evaluaciones','Publicar evaluaciones'),
  ('assessments.delete','Evaluaciones','Eliminar evaluaciones'),
  ('grades.read','Evaluaciones','Consultar calificaciones'),('grades.update','Evaluaciones','Calificar'),
  ('forums.moderate','Foros','Moderar foros'),('reports.read','Reportes','Consultar reportes'),
  ('forums.read','Foros','Consultar foros'),('forums.create','Foros','Crear foros'),
  ('forums.update','Foros','Editar foros'),('forums.publish','Foros','Publicar foros'),
  ('forums.delete','Foros','Eliminar foros'),
  ('users.read','Usuarios','Consultar usuarios'),('users.create','Usuarios','Crear usuarios'),
  ('users.update','Usuarios','Editar usuarios'),('roles.manage','Seguridad','Administrar roles'),
  ('permissions.manage','Seguridad','Administrar permisos'),
  ('certificates.manage','Certificados','Administrar certificados'),
  ('settings.manage','Configuración','Administrar configuración')
on conflict(clave) do nothing;

create table if not exists public.lms_rol_permisos (
  rol_id bigint not null references public.roles(id) on delete cascade,
  permiso text not null references public.lms_permisos(clave) on delete cascade,
  primary key(rol_id,permiso)
);
insert into public.lms_rol_permisos(rol_id,permiso)
select r.id,p.clave from public.roles r cross join public.lms_permisos p
where r.nombre='Administrador'
   or (r.nombre='Trainer' and p.clave in
      ('courses.read','courses.create','courses.update','assessments.read','assessments.create','assessments.update','grades.read','grades.update','forums.read','forums.create','forums.update','forums.moderate','reports.read','users.read'))
   or (r.nombre='Instructor' and p.clave in
      ('courses.read','courses.create','courses.update','assessments.manage','assessments.read','assessments.create','assessments.update','assessments.publish','assessments.delete','grades.read','grades.update','forums.read','forums.create','forums.update','forums.publish','forums.delete','forums.moderate','reports.read','users.read'))
   or (r.nombre in ('Moderador','Analista') and p.clave in
      ('courses.read','assessments.read','grades.read','forums.read','forums.moderate','reports.read','users.read'))
   or (r.nombre='Estudiante' and p.clave='courses.read')
on conflict do nothing;

create table if not exists public.lms_usuario_alcances (
  usuario_id bigint not null references public.usuarios(id) on delete cascade,
  tipo text not null check(tipo in ('campana','curso','grupo')),
  valor text not null,
  primary key(usuario_id,tipo,valor)
);
create table if not exists public.lms_acceso_auditoria (
  id bigserial primary key,
  actor_id bigint references public.usuarios(id),
  usuario_id bigint references public.usuarios(id),
  accion text not null,
  detalle jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists lms_acceso_auditoria_usuario_idx on public.lms_acceso_auditoria(usuario_id,created_at desc);

grant select,insert,update,delete on public.perfiles_laborales,public.lms_campanas,public.usuario_roles,
  public.lms_rol_permisos,public.lms_usuario_alcances to service_role;
grant select on public.lms_permisos to service_role;
grant select,insert on public.lms_acceso_auditoria to service_role;
grant usage,select on all sequences in schema public to service_role;

create or replace function public.lms_set_user_roles(p_actor bigint,p_user bigint,p_primary bigint,p_roles bigint[])
returns void language plpgsql security definer set search_path=public as $$
declare v_admin bigint; v_count integer;
begin
  select id into v_admin from roles where nombre='Administrador';
  if not exists(select 1 from usuarios where id=p_actor and "Estado"='Activo' and
    (rol_id=v_admin or exists(select 1 from usuario_roles where usuario_id=p_actor and rol_id=v_admin))) then
    raise exception 'Solo un administrador activo puede gestionar roles';
  end if;
  if p_primary is null or not p_primary=any(p_roles) or cardinality(p_roles)=0 then
    raise exception 'El rol principal debe estar incluido en los roles asignados';
  end if;
  if exists(select 1 from unnest(p_roles) r left join roles on roles.id=r where roles.id is null) then
    raise exception 'Rol inexistente';
  end if;
  perform pg_advisory_xact_lock(420261214);
  if exists(select 1 from usuarios u where u.id=p_user and u."Estado"='Activo' and
     (u.rol_id=v_admin or exists(select 1 from usuario_roles where usuario_id=u.id and rol_id=v_admin)))
     and not v_admin=any(p_roles) then
    select count(*) into v_count from usuarios u where u."Estado"='Activo' and u.id<>p_user and
      (u.rol_id=v_admin or exists(select 1 from usuario_roles where usuario_id=u.id and rol_id=v_admin));
    if v_count=0 then raise exception 'No se puede retirar el último administrador activo'; end if;
  end if;
  delete from usuario_roles where usuario_id=p_user and not rol_id=any(p_roles);
  insert into usuario_roles(usuario_id,rol_id,assigned_by)
    select p_user,r,p_actor from unnest(p_roles) r on conflict do nothing;
  update usuarios set rol_id=p_primary,
    requiere_cambio_password=case when exists(select 1 from roles where id=any(p_roles) and nombre in ('Administrador','Trainer','Moderador','Instructor','Analista'))
      then true else requiere_cambio_password end,
    dni_access_enabled=case when exists(select 1 from roles where id=any(p_roles) and nombre='Estudiante')
      and not exists(select 1 from roles where id=any(p_roles) and nombre in ('Administrador','Trainer','Moderador','Instructor','Analista'))
      then dni_access_enabled else false end
    where id=p_user;
  insert into lms_acceso_auditoria(actor_id,usuario_id,accion,detalle)
    values(p_actor,p_user,'roles.update',jsonb_build_object('primary',p_primary,'roles',p_roles));
end $$;
revoke all on function public.lms_set_user_roles(bigint,bigint,bigint,bigint[]) from public;
grant execute on function public.lms_set_user_roles(bigint,bigint,bigint,bigint[]) to service_role;

create or replace function public.lms_guard_last_admin() returns trigger
language plpgsql set search_path=public as $$
declare v_admin bigint; v_count integer;
begin
  if old."Estado"='Activo' and new."Estado"<>'Activo' then
    select id into v_admin from roles where nombre='Administrador';
    if old.rol_id=v_admin or exists(select 1 from usuario_roles where usuario_id=old.id and rol_id=v_admin) then
      perform pg_advisory_xact_lock(420261214);
      select count(*) into v_count from usuarios u where u."Estado"='Activo' and u.id<>old.id and
        (u.rol_id=v_admin or exists(select 1 from usuario_roles where usuario_id=u.id and rol_id=v_admin));
      if v_count=0 then raise exception 'No se puede desactivar el último administrador activo'; end if;
    end if;
  end if;
  return new;
end $$;
drop trigger if exists lms_guard_last_admin on public.usuarios;
create trigger lms_guard_last_admin before update of "Estado" on public.usuarios
for each row execute function public.lms_guard_last_admin();

create or replace function public.lms_guard_duplicate_dni() returns trigger
language plpgsql set search_path=public as $$
begin
  if nullif(new."DNI",'') is not null then
    perform pg_advisory_xact_lock(hashtext(new."DNI"));
    if exists(select 1 from usuarios where "DNI"=new."DNI") then
      raise exception 'Ya existe una cuenta para este DNI';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists lms_guard_duplicate_dni on public.usuarios;
create trigger lms_guard_duplicate_dni before insert on public.usuarios
for each row execute function public.lms_guard_duplicate_dni();
