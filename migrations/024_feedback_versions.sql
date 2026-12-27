-- Keep the currently approved lesson available while a replacement is reviewed.
alter table public.evaluacion_feedback_ia
  add column if not exists borrador_contenido jsonb,
  add column if not exists borrador_source_hash text,
  add column if not exists historial jsonb not null default '[]'::jsonb;
