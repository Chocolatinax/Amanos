-- Tabla de latido para el keep-alive (GET /health hace un UPSERT de la fila id = 1).
-- Una escritura real cuenta como actividad de usuario y evita que Supabase Free pause el proyecto.
begin;
create table if not exists public.keep_alive (
  id integer primary key,
  "pingedAt" timestamp not null
);
-- Igual que el resto del esquema: RLS sin políticas, solo la API (rol postgres) la toca.
alter table public.keep_alive enable row level security;
revoke all on public.keep_alive from anon, authenticated;
commit;
