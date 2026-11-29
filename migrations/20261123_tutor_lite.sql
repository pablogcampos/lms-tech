-- Apply before using tutor fields with Supabase; existing rows keep optional defaults.
alter table public.lecciones add column if not exists tutor_lite jsonb;
