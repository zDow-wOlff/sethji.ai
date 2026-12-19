-- seth.ji (sethji.ai) — Additive Migration 005: Atomic Postgres Distributed Rate Limiter
-- Idempotent: safe to re-run in Supabase Dashboard SQL Editor

create table if not exists public.api_rate_limits (
  key text primary key,
  window_start timestamptz not null,
  count int not null default 1
);

alter table public.api_rate_limits enable row level security;
-- Intentionally ZERO client RLS policies: service_role only.

create or replace function public.check_rate_limit(
  p_key text,
  p_limit int,
  p_window_seconds int
)
returns table (
  allowed boolean,
  remaining int,
  reset_at timestamptz
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_now timestamptz := now();
  v_window interval := make_interval(secs => greatest(1, p_window_seconds));
  v_count int;
  v_start timestamptz;
begin
  insert into public.api_rate_limits as r (key, window_start, count)
  values (p_key, v_now, 1)
  on conflict (key) do update
  set
    window_start = case
      when r.window_start + v_window <= v_now then v_now
      else r.window_start
    end,
    count = case
      when r.window_start + v_window <= v_now then 1
      else r.count + 1
    end
  returning r.count, r.window_start into v_count, v_start;

  return query select
    (v_count <= p_limit) as allowed,
    greatest(0, p_limit - v_count) as remaining,
    (v_start + v_window) as reset_at;
end;
$$;

revoke all on function public.check_rate_limit(text, int, int) from public;
grant execute on function public.check_rate_limit(text, int, int) to service_role;
