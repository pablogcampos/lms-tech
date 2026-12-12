-- Additive certificate studio schema. Apply once before enabling the new API.
alter table public.cursos
  add column if not exists certificacion_habilitada boolean not null default true,
  add column if not exists emision_automatica boolean not null default true,
  add column if not exists certificado_plantilla_id bigint,
  add column if not exists certificado_firmante_id bigint;

create table if not exists public.certificado_firmantes (
  id bigserial primary key,
  nombre text not null,
  cargo text not null,
  firma_path text,
  firma_mime text,
  creado_por bigint not null references public.usuarios(id),
  actualizado_por bigint references public.usuarios(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.certificado_firmantes enable row level security;
revoke all on public.certificado_firmantes from anon, authenticated;
grant select, insert, update, delete on public.certificado_firmantes to service_role;
grant usage, select on sequence public.certificado_firmantes_id_seq to service_role;

create table if not exists public.certificado_firmas_auditoria (
  id bigserial primary key,
  firmante_id bigint not null references public.certificado_firmantes(id) on delete cascade,
  accion text not null check (accion in ('crear','reemplazar','eliminar')),
  usuario_id bigint not null references public.usuarios(id),
  registrado_at timestamptz not null default now()
);
alter table public.certificado_firmas_auditoria enable row level security;
revoke all on public.certificado_firmas_auditoria from anon, authenticated;
grant select, insert on public.certificado_firmas_auditoria to service_role;
grant usage, select on sequence public.certificado_firmas_auditoria_id_seq to service_role;

alter table public.certificado_plantillas
  add column if not exists layout jsonb not null default '{}'::jsonb,
  add column if not exists predeterminada boolean not null default false,
  add column if not exists firmante_id bigint references public.certificado_firmantes(id) on delete set null,
  add column if not exists requiere_firma boolean not null default false,
  add column if not exists fondo_width integer,
  add column if not exists fondo_height integer,
  add column if not exists actualizado_por bigint references public.usuarios(id) on delete set null;

do $$ begin
  if not exists (select 1 from pg_constraint where conname='cursos_certificado_plantilla_fk') then
    alter table public.cursos add constraint cursos_certificado_plantilla_fk
      foreign key (certificado_plantilla_id) references public.certificado_plantillas(id) on delete set null;
  end if;
  if not exists (select 1 from pg_constraint where conname='cursos_certificado_firmante_fk') then
    alter table public.cursos add constraint cursos_certificado_firmante_fk
      foreign key (certificado_firmante_id) references public.certificado_firmantes(id) on delete set null;
  end if;
end $$;

alter table public.curso_asignaciones
  add column if not exists completed_at timestamptz;
alter table public.certificados
  add column if not exists plantilla_snapshot jsonb,
  add column if not exists pdf_path text,
  add column if not exists estado text not null default 'Emitido',
  add column if not exists error_emision text,
  add column if not exists finalizado_at timestamptz;

-- The background itself is an institutional asset; signature originals and issued PDFs stay private.
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('certificados-privados','certificados-privados',false,15728640,array['image/png','application/pdf'])
on conflict (id) do update set public=false;

insert into public.certificado_plantillas
  (nombre,descripcion,curso_id,titulo,subtitulo,cuerpo,color_principal,fondo_url,
   activo,predeterminada,fondo_width,fondo_height,layout)
select
  'Certificado institucional Techcenter+',
  'Plantilla institucional oficial; los textos fijos ya están impresos en la imagen.',
  null,'Certificado de finalización','','','#0B2035',
  '/assets/certificates/techcenter-institutional.png',true,true,1491,1055,
  '{"student":{"x":0.145,"y":0.405,"w":0.71,"h":0.065,"size":45,"minSize":25,"font":"Montserrat","weight":600,"align":"center","color":"#0B2035","lineHeight":1.12},"course":{"x":0.145,"y":0.545,"w":0.71,"h":0.06,"size":34,"minSize":20,"font":"Montserrat","weight":500,"align":"center","color":"#0B2035","lineHeight":1.12},"duration":{"x":0.278,"y":0.645,"w":0.12,"h":0.04,"size":23,"minSize":16,"font":"Montserrat","weight":400,"align":"center","color":"#0B2035","lineHeight":1.1},"date":{"x":0.685,"y":0.645,"w":0.16,"h":0.04,"size":18,"minSize":15,"font":"Montserrat","weight":400,"align":"center","color":"#0B2035","lineHeight":1.1},"signature":{"x":0.135,"y":0.74,"w":0.24,"h":0.083},"signer":{"x":0.135,"y":0.835,"w":0.24,"h":0.04,"size":23,"minSize":16,"font":"Montserrat","weight":600,"align":"center","color":"#0B2035","lineHeight":1.1},"role":{"x":0.135,"y":0.875,"w":0.24,"h":0.035,"size":19,"minSize":14,"font":"Montserrat","weight":400,"align":"center","color":"#0B2035","lineHeight":1.1}}'::jsonb
where not exists (select 1 from public.certificado_plantillas where nombre='Certificado institucional Techcenter+');

notify pgrst, 'reload schema';
