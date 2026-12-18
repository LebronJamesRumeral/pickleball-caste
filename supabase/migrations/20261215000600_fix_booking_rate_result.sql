create or replace function public.get_booking_rate(p_service_id uuid)
returns table (
  service_unit_price numeric,
  role_key text,
  role_name text,
  discount_percent numeric
)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  current_role text := 'customer';
  current_role_name text := 'Customer';
  current_discount numeric := 0;
  base_price numeric;
begin
  if auth.uid() is not null then
    if not exists (
      select 1 from public.profiles
      where id = auth.uid() and is_active and not must_change_password
    ) then
      raise exception 'This account cannot make bookings' using errcode = '42501';
    end if;
    select profile.role, role_row.display_name, role_row.discount_percent
    into current_role, current_role_name, current_discount
    from public.profiles as profile
    join public.roles as role_row on role_row.key = profile.role
    where profile.id = auth.uid();
  else
    select role_row.key, role_row.display_name, 0::numeric
    into current_role, current_role_name, current_discount
    from public.roles as role_row
    where role_row.key = 'customer';
  end if;

  select service.price into base_price
  from public.services as service
  where service.id = p_service_id and service.is_active;
  if base_price is null then
    raise exception 'The selected service is unavailable' using errcode = '22023';
  end if;

  service_unit_price := round(base_price * (1 - current_discount / 100), 2);
  role_key := current_role;
  role_name := current_role_name;
  discount_percent := current_discount;
  return next;
end;
$$;

revoke all on function public.get_booking_rate(uuid) from public;
grant execute on function public.get_booking_rate(uuid) to anon, authenticated;
