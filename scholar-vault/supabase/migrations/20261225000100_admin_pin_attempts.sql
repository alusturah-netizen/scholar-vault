begin;

create table if not exists public.admin_pin_attempts (
  ip_hash text primary key check (ip_hash ~ '^[0-9a-f]{64}$'),
  attempts integer not null default 0 check (attempts >= 0),
  window_started_at timestamptz not null default now(),
  locked_until timestamptz,
  updated_at timestamptz not null default now()
);

alter table public.admin_pin_attempts enable row level security;
revoke all on table public.admin_pin_attempts from public, anon, authenticated;
grant all on table public.admin_pin_attempts to service_role;

create or replace function public.register_admin_pin_attempt(p_ip_hash text, p_failed boolean)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_row public.admin_pin_attempts%rowtype;
  current_time_value timestamptz := now();
begin
  if p_ip_hash !~ '^[0-9a-f]{64}$' then
    return false;
  end if;

  delete from public.admin_pin_attempts
  where updated_at < current_time_value - interval '1 day';

  insert into public.admin_pin_attempts (ip_hash)
  values (p_ip_hash)
  on conflict (ip_hash) do nothing;

  select * into current_row
  from public.admin_pin_attempts
  where ip_hash = p_ip_hash
  for update;

  if current_row.locked_until is not null and current_row.locked_until > current_time_value then
    return false;
  end if;

  if current_row.window_started_at <= current_time_value - interval '15 minutes' then
    update public.admin_pin_attempts
    set attempts = case when p_failed then 1 else 0 end,
        window_started_at = current_time_value,
        locked_until = null,
        updated_at = current_time_value
    where ip_hash = p_ip_hash;
    return true;
  end if;

  if p_failed then
    update public.admin_pin_attempts
    set attempts = attempts + 1,
        locked_until = case when attempts + 1 >= 5 then current_time_value + interval '15 minutes' else null end,
        updated_at = current_time_value
    where ip_hash = p_ip_hash;
  else
    update public.admin_pin_attempts
    set attempts = 0,
        locked_until = null,
        window_started_at = current_time_value,
        updated_at = current_time_value
    where ip_hash = p_ip_hash;
  end if;

  return true;
end;
$$;

revoke all on function public.register_admin_pin_attempt(text, boolean) from public, anon, authenticated;
grant execute on function public.register_admin_pin_attempt(text, boolean) to service_role;

commit;
