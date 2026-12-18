insert into public.services (name, duration_minutes, price, description, sort_order)
values
  ('Club / Tenant / Hotel Guest', 60, 500, 'Your home court, any day of the week', 1),
  ('Staff Rate', 60, 250, 'ID must be presented', 2),
  ('Table / Racket Play', 60, 250, 'Includes 2 paddles and 1 ball', 3),
  ('Walk-in', 60, 600, 'Subject to court availability', 4)
on conflict (name) do nothing;

alter table public.roles
  add column if not exists service_id uuid;

alter table public.roles
  alter column display_name drop not null,
  alter column description drop not null,
  alter column is_active drop not null;

drop trigger if exists roles_audit_changes on public.roles;

update public.roles as role_row
set service_id = service.id,
    display_name = null,
    description = null,
    is_active = null
from public.services as service
where (role_row.key = 'customer' and service.name = 'Walk-in')
   or (role_row.key = 'staff' and service.name = 'Staff Rate');

insert into public.roles (key, display_name, description, is_active, sort_order, discount_percent, service_id)
select mapping.role_key, null, null, null, mapping.sort_order, 0, service.id
from (values
  ('club_tenant_hotel_guest', 4, 'Club / Tenant / Hotel Guest'),
  ('table_racket', 5, 'Table / Racket Play')
) as mapping(role_key, sort_order, service_name)
join public.services as service on service.name = mapping.service_name
on conflict (key) do update
set display_name = null,
    description = null,
    is_active = null,
    service_id = excluded.service_id;

alter table public.roles
  drop constraint if exists roles_display_name_check,
  drop constraint if exists roles_description_check,
  drop constraint if exists roles_discount_percent_check;

alter table public.roles
  drop column if exists discount_percent;

alter table public.roles
  drop constraint if exists roles_linked_metadata_check;
alter table public.roles
  add constraint roles_linked_metadata_check
  check (
    (service_id is null and display_name is not null and is_active is not null)
    or (service_id is not null and display_name is null and description is null and is_active is null)
  );
alter table public.roles
  add constraint roles_description_length_check
  check (description is null or length(description) <= 500);

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'roles_service_id_fkey'
      and conrelid = 'public.roles'::regclass
  ) then
    alter table public.roles
      add constraint roles_service_id_fkey
      foreign key (service_id) references public.services (id) on delete restrict;
  end if;
  if not exists (
    select 1 from pg_constraint
    where conname = 'roles_service_id_key'
      and conrelid = 'public.roles'::regclass
  ) then
    alter table public.roles
      add constraint roles_service_id_key unique (service_id);
  end if;
end;
$$;

alter table public.services
  drop constraint if exists services_description_length_check;
alter table public.services
  add constraint services_description_length_check
  check (length(description) <= 500);

create or replace function public.audit_role_change()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  role_key text := case when tg_op = 'DELETE' then old.key else new.key end;
  before_values jsonb;
  after_values jsonb;
begin
  if tg_op = 'UPDATE'
    and old.key is not distinct from new.key
    and old.display_name is not distinct from new.display_name
    and old.description is not distinct from new.description
    and old.is_active is not distinct from new.is_active
    and old.service_id is not distinct from new.service_id then
    return new;
  end if;

  if tg_op <> 'INSERT' then
    before_values := jsonb_build_object(
      'key', old.key,
      'display_name', old.display_name,
      'description', old.description,
      'is_active', old.is_active,
      'service_id', old.service_id
    );
  end if;
  if tg_op <> 'DELETE' then
    after_values := jsonb_build_object(
      'key', new.key,
      'display_name', new.display_name,
      'description', new.description,
      'is_active', new.is_active,
      'service_id', new.service_id
    );
  end if;

  insert into public.audit_logs (actor_id, actor_type, entity_type, entity_id, action, details)
  values (
    auth.uid(),
    case when auth.uid() is null then 'system' else 'admin' end,
    'role',
    role_key,
    case tg_op when 'INSERT' then 'role_created' when 'DELETE' then 'role_deleted' else 'role_updated' end,
    jsonb_build_object('before', before_values, 'after', after_values)
  );

  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;

create trigger roles_audit_changes
after insert or update or delete on public.roles
for each row execute function public.audit_role_change();

create or replace function public.audit_service_change()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  service_id uuid := case when tg_op = 'DELETE' then old.id else new.id end;
  before_values jsonb;
  after_values jsonb;
begin
  if tg_op <> 'INSERT' then
    before_values := to_jsonb(old) - 'updated_at';
  end if;
  if tg_op <> 'DELETE' then
    after_values := to_jsonb(new) - 'updated_at';
  end if;

  insert into public.audit_logs (actor_id, actor_type, entity_type, entity_id, action, details)
  values (
    auth.uid(),
    case when auth.uid() is null then 'system' else 'admin' end,
    'service',
    service_id::text,
    case tg_op when 'INSERT' then 'service_created' when 'DELETE' then 'service_deleted' else 'service_updated' end,
    jsonb_build_object('before', before_values, 'after', after_values)
  );

  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;

drop trigger if exists services_audit_changes on public.services;
create trigger services_audit_changes
after insert or update or delete on public.services
for each row execute function public.audit_service_change();

alter table public.audit_logs
  drop constraint if exists audit_logs_entity_type_check;
alter table public.audit_logs
  add constraint audit_logs_entity_type_check
  check (entity_type in ('booking', 'court', 'payment', 'account', 'role', 'service'));

alter table public.roles enable row level security;
drop policy if exists "Admins can manage roles" on public.roles;
drop policy if exists "Admins can read roles" on public.roles;
drop policy if exists "Public can read role service links" on public.roles;
create policy "Public can read role service links"
  on public.roles for select to anon, authenticated
  using (true);

revoke all on public.roles from anon, authenticated;
grant select (key, service_id) on public.roles to anon;
grant select on public.roles to authenticated;

revoke insert, update, delete on public.services from anon, authenticated;
revoke update (name, description, price) on public.services from authenticated;

revoke update on public.profiles from anon, authenticated;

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
    insert into public.services (name, description, price, is_active, duration_minutes, sort_order)
    values (trim(p_name), p_description, p_price, p_is_active, 60, p_sort_order)
    returning id into new_service_id;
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

  insert into public.services (name, description, price, duration_minutes, sort_order)
  values (trim(p_name), p_description, p_price, p_duration_minutes, p_sort_order)
  returning id into new_service_id;

  if p_create_role then
    insert into public.roles (key, display_name, description, is_active, sort_order, service_id)
    values (p_role_key, null, null, null, p_sort_order, new_service_id);
  end if;
  return new_service_id;
end;
$$;

create or replace function public.admin_delete_custom_role(
  p_role_id uuid,
  p_service_action text
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  target_role public.roles%rowtype;
  target_service public.services%rowtype;
begin
  if not public.is_admin() then
    raise exception 'Administrator access is required' using errcode = '42501';
  end if;
  if p_service_action is null or p_service_action not in ('unlink', 'deactivate', 'delete') then
    raise exception 'Choose unlink, deactivate, or delete for the linked service' using errcode = '22023';
  end if;

  select * into target_role
  from public.roles
  where id = p_role_id
  for update;
  if not found then raise exception 'The role was not found' using errcode = 'P0002'; end if;
  if target_role.key in ('customer', 'admin', 'staff') then
    raise exception 'System roles cannot be deleted' using errcode = '23514';
  end if;
  if exists (select 1 from public.profiles where role = target_role.key) then
    raise exception 'Reassign accounts using this role before deleting it' using errcode = '23503';
  end if;

  if target_role.service_id is not null then
    select * into target_service
    from public.services
    where id = target_role.service_id
    for update;

    if p_service_action = 'deactivate' then
      update public.services set is_active = false where id = target_service.id;
    elsif p_service_action = 'delete' then
      update public.roles
      set service_id = null,
          display_name = target_service.name,
          description = target_service.description,
          is_active = target_service.is_active
      where id = target_role.id;
      delete from public.services where id = target_service.id;
    else
      update public.roles
      set service_id = null,
          display_name = target_service.name,
          description = target_service.description,
          is_active = target_service.is_active
      where id = target_role.id;
    end if;
  end if;

  delete from public.roles where id = target_role.id;
end;
$$;

create or replace function public.admin_manage_account(
  p_actor_id uuid,
  p_target_id uuid,
  p_full_name text,
  p_mobile text,
  p_role text,
  p_is_active boolean,
  p_action text,
  p_must_change_password boolean default null
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  target public.profiles%rowtype;
  role_active boolean;
begin
  perform pg_advisory_xact_lock(hashtext('public.profiles:active-admin'));

  if not exists (
    select 1 from public.profiles
    where id = p_actor_id and role = 'admin' and is_active and not must_change_password
  ) then
    raise exception 'Administrator access is required' using errcode = '42501';
  end if;
  if p_action not in ('create', 'update', 'password_reset') then
    raise exception 'Invalid account action' using errcode = '22023';
  end if;
  select coalesce(service.is_active, role_row.is_active)
  into role_active
  from public.roles as role_row
  left join public.services as service on service.id = role_row.service_id
  where role_row.key = p_role;
  if role_active is null or (not role_active and not exists (
    select 1 from public.profiles where id = p_target_id and role = p_role
  )) then
    raise exception 'The selected role is unavailable' using errcode = '22023';
  end if;

  select * into target from public.profiles where id = p_target_id for update;
  if not found then raise exception 'The account was not found' using errcode = 'P0002'; end if;

  if (p_action = 'create' or p_full_name is distinct from target.full_name)
    and (p_full_name is null or length(trim(p_full_name)) not between 2 and 80) then
    raise exception 'Enter a name between 2 and 80 characters' using errcode = '22023';
  end if;
  if (p_action = 'create' or p_mobile is distinct from target.mobile)
    and (p_mobile is null or (p_mobile <> '' and p_mobile !~ '^(\+639|09)[0-9]{9}$')) then
    raise exception 'Enter a valid Philippine mobile number' using errcode = '22023';
  end if;

  if p_action = 'update' and p_actor_id = p_target_id
    and (target.role is distinct from p_role or target.is_active is distinct from p_is_active) then
    raise exception 'Administrators cannot change their own role or status' using errcode = '42501';
  end if;

  if target.role = 'admin' and target.is_active
    and (p_role is distinct from 'admin' or not p_is_active) then
    if p_actor_id = p_target_id then
      raise exception 'Administrators cannot change their own role or status' using errcode = '42501';
    end if;
    if (select count(*) from public.profiles where role = 'admin' and is_active) <= 1 then
      raise exception 'The last active administrator cannot be demoted or disabled' using errcode = '23514';
    end if;
  end if;

  perform set_config('app.account_management_actor_id', p_actor_id::text, true);
  perform set_config('app.account_management_action', p_action, true);

  update public.profiles
  set full_name = trim(p_full_name),
      mobile = p_mobile,
      role = p_role,
      is_active = p_is_active,
      must_change_password = coalesce(p_must_change_password, must_change_password)
  where id = p_target_id;

  if p_action = 'create' then
    insert into public.audit_logs (actor_id, actor_type, entity_type, entity_id, action, details)
    values (
      p_actor_id, 'admin', 'account', p_target_id::text, 'account_created',
      jsonb_build_object('email', target.email, 'full_name', trim(p_full_name), 'role', p_role)
    );
  elsif p_action = 'password_reset' then
    insert into public.audit_logs (actor_id, actor_type, entity_type, entity_id, action, details)
    values (
      p_actor_id, 'admin', 'account', p_target_id::text, 'password_reset_requested',
      jsonb_build_object('email', target.email)
    );
  end if;

  if coalesce(p_must_change_password, false) and p_action in ('create', 'password_reset') then
    insert into public.forced_password_change_hashes (user_id, password_hash)
    select id, encrypted_password
    from auth.users
    where id = p_target_id
    on conflict (user_id) do update
      set password_hash = excluded.password_hash,
          created_at = now();
  elsif p_must_change_password is false then
    delete from public.forced_password_change_hashes where user_id = p_target_id;
  end if;
end;
$$;

alter table public.bookings
  add column if not exists service_name_used text not null default '';

-- Backfill the new snapshot without treating the migration as a user edit.
alter table public.bookings disable trigger prevent_locked_booking_changes;

update public.bookings as booking
set service_name_used = service.name
from public.services as service
where booking.service_id = service.id
  and booking.service_name_used = '';

alter table public.bookings enable trigger prevent_locked_booking_changes;

drop function if exists public.get_booking_rate(uuid);

create function public.get_booking_rate(p_service_id uuid)
returns table (
  service_unit_price numeric,
  role_key text,
  role_name text,
  discount_percent numeric,
  is_authorized boolean
)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  account_role text := 'customer';
  account_name text := 'Walk-in';
  rate_role text;
  rate_name text;
  base_price numeric;
  service_active boolean;
begin
  if auth.uid() is not null then
    select profile.role into account_role
    from public.profiles as profile
    where profile.id = auth.uid()
      and profile.is_active
      and not profile.must_change_password;
    if not found then
      raise exception 'This account cannot make bookings' using errcode = '42501';
    end if;
    select coalesce(service.name, role_row.display_name)
    into account_name
    from public.roles as role_row
    left join public.services as service on service.id = role_row.service_id
    where role_row.key = account_role;
  end if;

  select service.price, service.is_active, role_row.key, service.name
  into base_price, service_active, rate_role, rate_name
  from public.services as service
  left join public.roles as role_row on role_row.service_id = service.id
  where service.id = p_service_id;
  if not found or not service_active then
    raise exception 'The selected service is unavailable' using errcode = '22023';
  end if;

  service_unit_price := base_price;
  role_key := account_role;
  role_name := coalesce(account_name, account_role);
  discount_percent := 0;
  is_authorized := rate_role = 'customer'
    or (auth.uid() is not null and rate_role = account_role);
  return next;
end;
$$;

revoke all on function public.get_booking_rate(uuid) from public;
grant execute on function public.get_booking_rate(uuid) to anon, authenticated;

create or replace function public.apply_booking_role_pricing()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  account_role text := 'customer';
  service_rate_role text;
  service_name text;
  base_price numeric;
  service_active boolean;
  rate_role_name text;
begin
  if tg_op <> 'INSERT' then return new; end if;

  if auth.uid() is not null then
    select profile.role into account_role
    from public.profiles as profile
    where profile.id = auth.uid()
      and profile.is_active
      and not profile.must_change_password;
    if not found then
      raise exception 'This account cannot make bookings' using errcode = '42501';
    end if;
  end if;

  select service.name, service.price, service.is_active, role_row.key, service.name
  into service_name, base_price, service_active, service_rate_role, rate_role_name
  from public.services as service
  left join public.roles as role_row on role_row.service_id = service.id
  where service.id = new.service_id;

  if not found or not service_active then
    raise exception 'The selected service is unavailable' using errcode = '23514';
  end if;
  if service_rate_role is null then
    raise exception 'The selected service is not linked to an authorized booking role'
      using errcode = '42501';
  end if;
  if service_rate_role <> 'customer'
    and (auth.uid() is null or service_rate_role is distinct from account_role) then
    raise exception 'Your account does not have access to this booking rate'
      using errcode = '42501';
  end if;

  new.service_name_used := service_name;
  new.role_key_used := service_rate_role;
  new.role_name_used := rate_role_name;
  new.role_discount_percent := 0;
  new.service_unit_price_used := base_price;
  new.quoted_amount := round(
    base_price *
    (extract(epoch from (new.end_time - new.start_time)) / 3600)::numeric,
    2
  );
  return new;
end;
$$;

drop trigger if exists zzzz_bookings_apply_role_pricing on public.bookings;
create trigger zzzz_bookings_apply_role_pricing
before insert on public.bookings
for each row execute function public.apply_booking_role_pricing();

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
  service_accessible boolean;
begin
  select rate.is_authorized into service_accessible
  from public.get_booking_rate(p_service_id) as rate;
  if not found or not service_accessible then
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

drop policy if exists "Public can create pending bookings" on public.bookings;
create policy "Public can create pending bookings"
  on public.bookings for insert to anon, authenticated
  with check (
    status = 'pending'
    and (
      auth.uid() is null
      or exists (
        select 1 from public.profiles
        where id = auth.uid() and is_active and not must_change_password
      )
    )
  );

revoke all on function public.update_role_service(uuid, uuid, text, text, numeric, boolean) from public, anon;
revoke all on function public.admin_update_unlinked_role(uuid, text, text, boolean) from public, anon;
revoke all on function public.admin_create_role(text, text, text, boolean, numeric, boolean, integer) from public, anon;
revoke all on function public.admin_create_service(text, text, numeric, integer, boolean, text, integer) from public, anon;
revoke all on function public.admin_delete_custom_role(uuid, text) from public, anon;
revoke all on function public.create_booking(text, text, text, uuid, smallint, date, time, time, text, uuid) from public;
grant execute on function public.update_role_service(uuid, uuid, text, text, numeric, boolean) to authenticated;
grant execute on function public.admin_update_unlinked_role(uuid, text, text, boolean) to authenticated;
grant execute on function public.admin_create_role(text, text, text, boolean, numeric, boolean, integer) to authenticated;
grant execute on function public.admin_create_service(text, text, numeric, integer, boolean, text, integer) to authenticated;
grant execute on function public.admin_delete_custom_role(uuid, text) to authenticated;
grant execute on function public.create_booking(text, text, text, uuid, smallint, date, time, time, text, uuid) to anon, authenticated;

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    begin
      alter publication supabase_realtime add table public.roles;
    exception when duplicate_object then
      null;
    end;
    begin
      alter publication supabase_realtime add table public.services;
    exception when duplicate_object then
      null;
    end;
  end if;
end;
$$;
