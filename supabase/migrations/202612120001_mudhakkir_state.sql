-- Hybrid application state store for Muddhakkir.
-- The application accesses this table only from the server using the service role key.
create table if not exists public.mudhakkir_state (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now()
);

alter table public.mudhakkir_state enable row level security;
revoke all on table public.mudhakkir_state from anon, authenticated;
grant select, insert, update, delete on table public.mudhakkir_state to service_role;

comment on table public.mudhakkir_state is
  'Durable JSONB state during the Upstash-to-Supabase hybrid storage transition.';
