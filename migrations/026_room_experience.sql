-- Additive settings for room booking. Existing bookings remain valid.
alter table public.room_spaces add column if not exists equipment text[] not null default '{}';
alter table public.room_spaces add column if not exists areas text[] not null default '{}';
alter table public.room_spaces add column if not exists photo_type text;
alter table public.room_spaces add column if not exists photo_bytes bytea;
alter table public.room_bookings add column if not exists participants integer check (participants is null or participants between 1 and 1000);
alter table public.room_bookings add column if not exists admin_note text;
