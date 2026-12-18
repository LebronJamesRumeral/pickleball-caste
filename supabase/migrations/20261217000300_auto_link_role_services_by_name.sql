drop function if exists public.admin_set_role_service(uuid, uuid);

create or replace function public.normalize_role_service_name(p_name text)
returns text
language sql
immutable
as $$
  select regexp_replace(lower(trim(p_name)), '[^[:alnum:]]+', '', 'g');
$$;

create or replace function public.auto_link_role_service_by_name(p_name text)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  normalized_name text := public.normalize_role_service_name(p_name);
  matching_role_count integer;
  matching_service_count integer;
  matching_role_id uuid;
  matching_service_id uuid;
begin
  if normalized_name is null or normalized_name = '' then
    return;
  end if;

  perform pg_advisory_xact_lock(hashtext('role-service-name:' || normalized_name));

  select count(*) into matching_role_count
  from public.roles as role_row
  where role_row.service_id is null
    and role_row.display_name is not null
    and public.normalize_role_service_name(role_row.display_name) = normalized_name;

  select count(*) into matching_service_count
  from public.services as service
  where public.normalize_role_service_name(service.name) = normalized_name
    and not exists (
      select 1 from public.roles as role_row
      where role_row.service_id = service.id
    );

  if matching_role_count <> 1 or matching_service_count <> 1 then
    return;
  end if;

  select role_row.id into matching_role_id
  from public.roles as role_row
  where role_row.service_id is null
    and role_row.display_name is not null
    and public.normalize_role_service_name(role_row.display_name) = normalized_name
  for update;
  if not found then return; end if;

  select service.id into matching_service_id
  from public.services as service
  where public.normalize_role_service_name(service.name) = normalized_name
    and not exists (
      select 1 from public.roles as role_row
      where role_row.service_id = service.id
    )
  for update;
  if not found then return; end if;

  update public.roles
  set service_id = matching_service_id,
      display_name = null,
      description = null,
      is_active = null
  where id = matching_role_id and service_id is null;
end;
$$;

revoke all on function public.normalize_role_service_name(text) from public, anon, authenticated;
revoke all on function public.auto_link_role_service_by_name(text) from public, anon, authenticated;

do $$
declare
  candidate_name text;
begin
  for candidate_name in
    select role_row.display_name
    from public.roles as role_row
    where role_row.service_id is null and role_row.display_name is not null
    union
    select service.name
    from public.services as service
  loop
    perform public.auto_link_role_service_by_name(candidate_name);
  end loop;
end;
$$;

create or replace function public.update_role_service(
  p_role_id uuid,
  p_service_id uuid,
  p_name text,
  p_description text,
  p_price numeric,
  p_is_active boolean
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  target_service_id uuid;
  linked_role_id uuid;
begin
  if not public.is_admin() then
    raise exception 'Administrator access is required' using errcode = '42501';
  end if;
  if (p_role_id is null) = (p_service_id is null) then
    raise exception 'Provide exactly one role or service id' using errcode = '22023';
  end if;
  if p_name is null or length(trim(p_name)) not between 2 and 80 then
    raise exception 'Service names must be between 2 and 80 characters' using errcode = '22023';
  end if;
  if p_description is null or length(p_description) > 500 then
    raise exception 'Service descriptions must be 500 characters or fewer' using errcode = '22023';
  end if;
  if p_price is null or p_price < 0 then
    raise exception 'Service price must be non-negative' using errcode = '22023';
  end if;
  if p_is_active is null then
    raise exception 'Service active state is required' using errcode = '22023';
  end if;

  if p_role_id is not null then
    select service_id into target_service_id
    from public.roles
    where id = p_role_id
    for update;
    if not found then raise exception 'The role was not found' using errcode = 'P0002'; end if;
    if target_service_id is null then
      raise exception 'This role has no linked booking service' using errcode = '22023';
    end if;
  else
    target_service_id := p_service_id;
  end if;

  perform 1 from public.services where id = target_service_id for update;
  if not found then raise exception 'The service was not found' using errcode = 'P0002'; end if;

  update public.roles
  set updated_at = now()
  where service_id = target_service_id
  returning id into linked_role_id;

  update public.services
  set name = trim(p_name),
      description = p_description,
      price = p_price,
      is_active = p_is_active
  where id = target_service_id;

  if linked_role_id is null then
    perform public.auto_link_role_service_by_name(p_name);
  end if;
end;
$$;

create or replace function public.admin_update_unlinked_role(
  p_role_id uuid,
  p_name text,
  p_description text,
  p_is_active boolean
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if not public.is_admin() then
    raise exception 'Administrator access is required' using errcode = '42501';
  end if;
  if p_name is null or length(trim(p_name)) not between 2 and 80 then
    raise exception 'Role names must be between 2 and 80 characters' using errcode = '22023';
  end if;
  if p_description is null or length(p_description) > 500 then
    raise exception 'Role descriptions must be 500 characters or fewer' using errcode = '22023';
  end if;
  if p_is_active is null then
    raise exception 'Role active state is required' using errcode = '22023';
  end if;

  update public.roles
  set display_name = trim(p_name),
      description = p_description,
      is_active = p_is_active
  where id = p_role_id and service_id is null;
  if not found then
    raise exception 'The role was not found or is linked to a booking service' using errcode = '22023';
  end if;

  perform public.auto_link_role_service_by_name(p_name);
end;
$$;

create or replace function public.admin_create_role(
  p_key text,
  p_name text,
  p_description text,
  p_create_service boolean,
  p_price numeric,
  p_is_active boolean,
  p_sort_order integer
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  new_role_id uuid;
  new_service_id uuid;
  normalized_name text;
  service_match_count integer;
  unlinked_service_match_count integer;
begin
  if not public.is_admin() then
    raise exception 'Administrator access is required' using errcode = '42501';
  end if;
  if p_key is null or p_key !~ '^[a-z][a-z0-9_-]*$' then
    raise exception 'Role key is invalid' using errcode = '22023';
  end if;
  if p_name is null or length(trim(p_name)) not between 2 and 80 then
    raise exception 'Role names must be between 2 and 80 characters' using errcode = '22023';
  end if;
  if p_description is null or length(p_description) > 500 then
    raise exception 'Role descriptions must be 500 characters or fewer' using errcode = '22023';
  end if;
  if p_create_service and (p_price is null or p_price < 0) then
    raise exception 'Service price must be non-negative' using errcode = '22023';
  end if;

  if p_create_service then
    normalized_name := public.normalize_role_service_name(p_name);
    perform pg_advisory_xact_lock(hashtext('role-service-name:' || normalized_name));
    select count(*) into service_match_count
    from public.services as service
    where public.normalize_role_service_name(service.name) = normalized_name;
    select count(*) into unlinked_service_match_count
    from public.services as service
    where public.normalize_role_service_name(service.name) = normalized_name
      and not exists (
        select 1 from public.roles as role_row
        where role_row.service_id = service.id
      );

    if service_match_count > 1 then
      raise exception 'More than one booking service matches this role name' using errcode = '22023';
    elsif service_match_count = 1 and unlinked_service_match_count = 0 then
      raise exception 'A service matching this role name is already linked to another role'
        using errcode = '23505';
    elsif service_match_count = 1 then
      select service.id into new_service_id
      from public.services as service
      where public.normalize_role_service_name(service.name) = normalized_name
        and not exists (
          select 1 from public.roles as role_row
          where role_row.service_id = service.id
        )
      for update;
      update public.services
      set name = trim(p_name),
          description = p_description,
          price = p_price,
          is_active = p_is_active
      where id = new_service_id;
    else
      insert into public.services (name, description, price, is_active, duration_minutes, sort_order)
      values (trim(p_name), p_description, p_price, p_is_active, 60, p_sort_order)
      returning id into new_service_id;
    end if;
  end if;

  insert into public.roles (
    key, display_name, description, is_active, sort_order, service_id
  )
  values (
    p_key,
    case when p_create_service then null else trim(p_name) end,
    case when p_create_service then null else p_description end,
    case when p_create_service then null else p_is_active end,
    p_sort_order,
    new_service_id
  )
  returning id into new_role_id;

  if new_service_id is null then
    perform public.auto_link_role_service_by_name(p_name);
  end if;
  return new_role_id;
end;
$$;

create or replace function public.admin_create_service(
  p_name text,
  p_description text,
  p_price numeric,
  p_duration_minutes integer,
  p_create_role boolean,
  p_role_key text,
  p_sort_order integer
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  new_service_id uuid;
  normalized_name text;
  service_match_count integer;
  unlinked_service_match_count integer;
  matching_role_count integer;
  matching_role_id uuid;
begin
  if not public.is_admin() then
    raise exception 'Administrator access is required' using errcode = '42501';
  end if;
  if p_name is null or length(trim(p_name)) not between 2 and 80 then
    raise exception 'Service names must be between 2 and 80 characters' using errcode = '22023';
  end if;
  if p_description is null or length(p_description) > 500 then
    raise exception 'Service descriptions must be 500 characters or fewer' using errcode = '22023';
  end if;
  if p_price is null or p_price < 0 then
    raise exception 'Service price must be non-negative' using errcode = '22023';
  end if;
  if p_duration_minutes is null or p_duration_minutes <= 0 then
    raise exception 'Session duration must be positive' using errcode = '22023';
  end if;
  if p_create_role and (p_role_key is null or p_role_key !~ '^[a-z][a-z0-9_-]*$') then
    raise exception 'Role key is invalid' using errcode = '22023';
  end if;

  normalized_name := public.normalize_role_service_name(p_name);
  perform pg_advisory_xact_lock(hashtext('role-service-name:' || normalized_name));
  select count(*) into service_match_count
  from public.services as service
  where public.normalize_role_service_name(service.name) = normalized_name;
  select count(*) into unlinked_service_match_count
  from public.services as service
  where public.normalize_role_service_name(service.name) = normalized_name
    and not exists (
      select 1 from public.roles as role_row
      where role_row.service_id = service.id
    );

  if service_match_count > 1 then
    raise exception 'More than one booking service matches this name' using errcode = '22023';
  elsif service_match_count = 1 and unlinked_service_match_count = 0 then
    raise exception 'A matching booking service is already linked to a role' using errcode = '23505';
  elsif service_match_count = 1 then
    select service.id into new_service_id
    from public.services as service
    where public.normalize_role_service_name(service.name) = normalized_name
      and not exists (
        select 1 from public.roles as role_row
        where role_row.service_id = service.id
      )
    for update;
    update public.services
    set name = trim(p_name),
        description = p_description,
        price = p_price,
        duration_minutes = p_duration_minutes,
        sort_order = p_sort_order
    where id = new_service_id;
  else
    insert into public.services (name, description, price, duration_minutes, sort_order)
    values (trim(p_name), p_description, p_price, p_duration_minutes, p_sort_order)
    returning id into new_service_id;
  end if;

  if p_create_role then
    select count(*) into matching_role_count
    from public.roles as role_row
    where role_row.service_id is null
      and role_row.display_name is not null
      and public.normalize_role_service_name(role_row.display_name) = normalized_name;
    if matching_role_count > 1 then
      raise exception 'More than one role matches this service name' using errcode = '22023';
    elsif matching_role_count = 1 then
      select role_row.id into matching_role_id
      from public.roles as role_row
      where role_row.service_id is null
        and role_row.display_name is not null
        and public.normalize_role_service_name(role_row.display_name) = normalized_name
      for update;
      update public.roles
      set service_id = new_service_id,
          display_name = null,
          description = null,
          is_active = null
      where id = matching_role_id and service_id is null;
    else
      insert into public.roles (key, display_name, description, is_active, sort_order, service_id)
      values (p_role_key, null, null, null, p_sort_order, new_service_id);
    end if;
  else
    perform public.auto_link_role_service_by_name(p_name);
  end if;
  return new_service_id;
end;
$$;

revoke all on function public.update_role_service(uuid, uuid, text, text, numeric, boolean) from public, anon;
revoke all on function public.admin_update_unlinked_role(uuid, text, text, boolean) from public, anon;
revoke all on function public.admin_create_role(text, text, text, boolean, numeric, boolean, integer) from public, anon;
revoke all on function public.admin_create_service(text, text, numeric, integer, boolean, text, integer) from public, anon;
grant execute on function public.update_role_service(uuid, uuid, text, text, numeric, boolean) to authenticated;
grant execute on function public.admin_update_unlinked_role(uuid, text, text, boolean) to authenticated;
grant execute on function public.admin_create_role(text, text, text, boolean, numeric, boolean, integer) to authenticated;
grant execute on function public.admin_create_service(text, text, numeric, integer, boolean, text, integer) to authenticated;
