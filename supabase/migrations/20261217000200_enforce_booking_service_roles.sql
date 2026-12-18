create or replace function public.create_booking(
  p_customer_name text,
  p_customer_email text,
  p_customer_phone text,
  p_service_id uuid,
  p_court_number smallint,
  p_booking_date date,
  p_start_time time,
  p_end_time time,
  p_notes text,
  p_access_token uuid
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  account_role text := 'customer';
  service_role text;
  service_active boolean;
begin
  if auth.uid() is not null then
    select profile.role
    into account_role
    from public.profiles as profile
    where profile.id = auth.uid()
      and profile.is_active
      and not profile.must_change_password;
    if not found then
      raise exception 'This account cannot make bookings' using errcode = '42501';
    end if;
  end if;

  select role_row.key, service.is_active
  into service_role, service_active
  from public.services as service
  left join public.roles as role_row on role_row.service_id = service.id
  where service.id = p_service_id;
  if not found or not service_active then
    raise exception 'The selected service is unavailable' using errcode = '22023';
  end if;
  if service_role is null then
    raise exception 'The selected service is not linked to an authorized booking role'
      using errcode = '42501';
  end if;
  if service_role <> 'customer'
    and (auth.uid() is null or service_role is distinct from account_role) then
    raise exception 'Your account does not have access to this booking rate'
      using errcode = '42501';
  end if;

  insert into public.bookings (
    customer_name,
    customer_email,
    customer_phone,
    service_id,
    court_number,
    booking_date,
    start_time,
    end_time,
    notes,
    customer_access_token
  )
  values (
    p_customer_name,
    p_customer_email,
    p_customer_phone,
    p_service_id,
    p_court_number,
    p_booking_date,
    p_start_time,
    p_end_time,
    coalesce(p_notes, ''),
    coalesce(p_access_token, gen_random_uuid())
  );
end;
$$;

create or replace function public.admin_set_role_service(
  p_role_id uuid,
  p_service_id uuid
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  target_role public.roles%rowtype;
  previous_service public.services%rowtype;
begin
  if not public.is_admin() then
    raise exception 'Administrator access is required' using errcode = '42501';
  end if;

  select *
  into target_role
  from public.roles
  where id = p_role_id
  for update;
  if not found then
    raise exception 'The role was not found' using errcode = 'P0002';
  end if;

  if target_role.key = 'customer' and p_service_id is distinct from target_role.service_id then
    raise exception 'The customer role must remain linked to Walk-in' using errcode = '22023';
  end if;
  if p_service_id is not null then
    perform 1 from public.services where id = p_service_id for update;
    if not found then
      raise exception 'The booking service was not found' using errcode = 'P0002';
    end if;
    if exists (
      select 1
      from public.roles
      where service_id = p_service_id and id <> p_role_id
    ) then
      raise exception 'The booking service is already linked to another role'
        using errcode = '23505';
    end if;
  end if;

  if target_role.service_id is not distinct from p_service_id then
    return;
  end if;
  if p_service_id is null and target_role.service_id is not null then
    select * into previous_service
    from public.services
    where id = target_role.service_id;
    if not found then
      raise exception 'The current booking service was not found' using errcode = 'P0002';
    end if;
    update public.roles
    set service_id = null,
        display_name = previous_service.name,
        description = previous_service.description,
        is_active = previous_service.is_active
    where id = p_role_id;
  else
    update public.roles
    set service_id = p_service_id,
        display_name = null,
        description = null,
        is_active = null
    where id = p_role_id;
  end if;
end;
$$;

drop policy if exists "Public can create pending bookings" on public.bookings;
create policy "Public can create pending bookings"
  on public.bookings for insert to anon, authenticated
  with check (
    status = 'pending'
    and (
      auth.uid() is null
      or exists (
        select 1
        from public.profiles
        where id = auth.uid() and is_active and not must_change_password
      )
    )
  );

drop policy if exists "Public can read active services" on public.services;
drop policy if exists "Public can read booking services" on public.services;
create policy "Public can read booking services"
  on public.services for select to anon, authenticated
  using (
    is_active
    or (select public.is_admin())
    or exists (
      select 1
      from public.roles as role_row
      where role_row.service_id = services.id
    )
  );

revoke all on function public.create_booking(text, text, text, uuid, smallint, date, time, time, text, uuid) from public;
grant execute on function public.create_booking(text, text, text, uuid, smallint, date, time, time, text, uuid) to anon, authenticated;
revoke all on function public.admin_set_role_service(uuid, uuid) from public, anon;
grant execute on function public.admin_set_role_service(uuid, uuid) to authenticated;
