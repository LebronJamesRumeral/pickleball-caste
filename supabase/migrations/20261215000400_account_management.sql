alter table public.services
  add column if not exists description text not null default '',
  add column if not exists sort_order integer not null default 0;

create table if not exists public.roles (
  id uuid primary key default gen_random_uuid(),
  key text not null unique check (key ~ '^[a-z][a-z0-9_-]*$'),
  display_name text not null check (length(trim(display_name)) between 2 and 80),
  description text not null default '' check (length(description) <= 500),
  is_active boolean not null default true,
  sort_order integer not null default 0,
  discount_percent numeric(5, 2) not null default 0
    check (discount_percent between 0 and 100),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

insert into public.roles (key, display_name, description, sort_order, discount_percent)
values
  ('customer', 'Customer', 'Standard booking rate.', 1, 0),
  ('admin', 'Administrator', 'Manage accounts, roles, pricing, and bookings.', 2, 0),
  ('staff', 'Staff', 'Staff account for staff-specific booking rates.', 3, 0)
on conflict (key) do nothing;

alter table public.profiles
  add column if not exists full_name text not null default '',
  add column if not exists mobile text not null default '',
  add column if not exists is_active boolean not null default true,
  add column if not exists must_change_password boolean not null default false,
  add column if not exists updated_at timestamptz not null default now();

create table if not exists public.forced_password_change_hashes (
  user_id uuid primary key references auth.users (id) on delete cascade,
  password_hash text,
  created_at timestamptz not null default now()
);
alter table public.forced_password_change_hashes enable row level security;
revoke all on public.forced_password_change_hashes from public, anon, authenticated;

create or replace function public.create_profile_for_new_user()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  insert into public.profiles (id, email, full_name, mobile)
  values (
    new.id,
    new.email,
    coalesce(new.raw_user_meta_data ->> 'full_name', ''),
    coalesce(new.raw_user_meta_data ->> 'mobile', '')
  )
  on conflict (id) do update
    set email = excluded.email;

  if tg_op = 'INSERT' and new.raw_user_meta_data ->> 'must_change_password' = 'true' then
    insert into public.forced_password_change_hashes (user_id, password_hash)
    values (new.id, new.encrypted_password)
    on conflict (user_id) do update
      set password_hash = excluded.password_hash,
          created_at = now();
  end if;
  return new;
end;
$$;

alter table public.profiles
  drop constraint if exists profiles_role_check;

alter table public.profiles
  drop constraint if exists profiles_role_fkey;

alter table public.profiles
  add constraint profiles_role_fkey
  foreign key (role) references public.roles (key) on update restrict on delete restrict;

create index if not exists profiles_role_idx on public.profiles (role);
create index if not exists profiles_active_idx on public.profiles (is_active);

drop trigger if exists profiles_set_updated_at on public.profiles;
create trigger profiles_set_updated_at
before update on public.profiles
for each row execute function public.set_updated_at();

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1
    from public.profiles
    where id = (select auth.uid())
      and role = 'admin'
      and is_active
      and not must_change_password
  );
$$;

alter table public.roles enable row level security;

drop policy if exists "Admins can read roles" on public.roles;
create policy "Admins can read roles"
  on public.roles for select to authenticated
  using ((select public.is_admin()));

drop policy if exists "Admins can manage roles" on public.roles;
create policy "Admins can manage roles"
  on public.roles for all to authenticated
  using ((select public.is_admin()))
  with check ((select public.is_admin()));

grant select, insert, update, delete on public.roles to authenticated;
revoke all on public.roles from anon;

create or replace function public.audit_role_change()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  actor_kind text := case when auth.uid() is null then 'system' else 'admin' end;
  role_key text := case when tg_op = 'DELETE' then old.key else new.key end;
begin
  if tg_op = 'DELETE' and old.key in ('admin', 'staff') then
    raise exception 'System roles cannot be deleted';
  end if;
  if tg_op = 'UPDATE' and old.key in ('admin', 'staff') and new.key is distinct from old.key then
    raise exception 'System role keys cannot be renamed';
  end if;

  insert into public.audit_logs (actor_id, actor_type, entity_type, entity_id, action, details)
  values (
    auth.uid(),
    actor_kind,
    'role',
    role_key,
    case tg_op when 'INSERT' then 'role_created' when 'DELETE' then 'role_deleted' else 'role_updated' end,
    case
      when tg_op = 'DELETE' then jsonb_build_object('display_name', old.display_name)
      when tg_op = 'INSERT' then jsonb_build_object(
        'display_name', new.display_name,
        'description', new.description,
        'discount_percent', new.discount_percent,
        'is_active', new.is_active
      )
      else jsonb_build_object(
        'old_display_name', old.display_name,
        'new_display_name', new.display_name,
        'old_description', old.description,
        'new_description', new.description,
        'old_discount_percent', old.discount_percent,
        'new_discount_percent', new.discount_percent,
        'old_is_active', old.is_active,
        'new_is_active', new.is_active
      )
    end
  );

  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;

drop trigger if exists roles_audit_changes on public.roles;
create trigger roles_audit_changes
after insert or update or delete on public.roles
for each row execute function public.audit_role_change();

drop trigger if exists roles_set_updated_at on public.roles;
create trigger roles_set_updated_at
before update on public.roles
for each row execute function public.set_updated_at();

alter table public.audit_logs
  drop constraint if exists audit_logs_entity_type_check;
alter table public.audit_logs
  add constraint audit_logs_entity_type_check
  check (entity_type in ('booking', 'court', 'payment', 'account', 'role'));

create or replace function public.guard_profile_account_changes()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  actor_id uuid;
  active_admin_count integer;
begin
  if old.role is distinct from new.role or old.is_active is distinct from new.is_active then
    actor_id := nullif(current_setting('app.account_management_actor_id', true), '')::uuid;
    if actor_id is null then actor_id := auth.uid(); end if;

    if actor_id is null or not exists (
      select 1 from public.profiles
      where id = actor_id and role = 'admin' and is_active and not must_change_password
    ) then
      raise exception 'Administrator access is required to change account roles or status'
        using errcode = '42501';
    end if;

    if actor_id = old.id then
      raise exception 'Administrators cannot change their own role or status'
        using errcode = '42501';
    end if;

    perform pg_advisory_xact_lock(hashtext('public.profiles:active-admin'));
    if old.role = 'admin' and old.is_active
      and (new.role is distinct from 'admin' or not new.is_active) then
      select count(*) into active_admin_count
      from public.profiles
      where role = 'admin' and is_active;
      if active_admin_count <= 1 then
        raise exception 'The last active administrator cannot be demoted or disabled'
          using errcode = '23514';
      end if;
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists profiles_guard_account_changes on public.profiles;
create trigger profiles_guard_account_changes
before update on public.profiles
for each row execute function public.guard_profile_account_changes();

create or replace function public.audit_profile_change()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  actor_id uuid;
  audit_action text;
  actor_kind text;
begin
  actor_id := nullif(current_setting('app.account_management_actor_id', true), '')::uuid;
  if actor_id is null then actor_id := auth.uid(); end if;
  actor_kind := case
    when actor_id is null then 'system'
    when actor_id = new.id then 'customer'
    else 'admin'
  end;
  audit_action := case
    when current_setting('app.account_management_action', true) = 'create' then 'account_created'
    when current_setting('app.account_management_action', true) = 'password_reset' then 'password_reset_requested'
    when old.role is distinct from new.role then 'account_role_changed'
    when old.is_active is distinct from new.is_active then
      case when new.is_active then 'account_enabled' else 'account_disabled' end
    when old.must_change_password and not new.must_change_password then 'password_changed'
    else 'account_updated'
  end;

  if current_setting('app.account_management_action', true) in ('create', 'password_reset') then
    return new;
  end if;

  insert into public.audit_logs (actor_id, actor_type, entity_type, entity_id, action, details)
  values (
    actor_id,
    actor_kind,
    'account',
    new.id::text,
    audit_action,
    jsonb_build_object(
      'email', new.email,
      'full_name', new.full_name,
      'mobile', new.mobile,
      'old_role', old.role,
      'new_role', new.role,
      'old_is_active', old.is_active,
      'new_is_active', new.is_active
    )
  );
  return new;
end;
$$;

drop trigger if exists profiles_audit_changes on public.profiles;
create trigger profiles_audit_changes
after update on public.profiles
for each row
when (
  old.full_name is distinct from new.full_name
  or old.mobile is distinct from new.mobile
  or old.role is distinct from new.role
  or old.is_active is distinct from new.is_active
  or old.must_change_password is distinct from new.must_change_password
)
execute function public.audit_profile_change();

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
  select is_active into role_active from public.roles where key = p_role;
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

revoke all on function public.admin_manage_account(uuid, uuid, text, text, text, boolean, text, boolean) from public, anon, authenticated;
grant execute on function public.admin_manage_account(uuid, uuid, text, text, text, boolean, text, boolean) to service_role;

create or replace function public.complete_forced_password_change()
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  stored_password_hash text;
  current_password_hash text;
begin
  if auth.uid() is null then
    raise exception 'Authentication is required' using errcode = '42501';
  end if;
  select password_hash into stored_password_hash
  from public.forced_password_change_hashes
  where user_id = auth.uid();
  if not found then
    raise exception 'No forced password change is pending' using errcode = '22023';
  end if;
  select encrypted_password into current_password_hash
  from auth.users
  where id = auth.uid();
  if current_password_hash is null or current_password_hash is not distinct from stored_password_hash then
    raise exception 'Choose a new password before continuing' using errcode = '22023';
  end if;
  update public.profiles
  set must_change_password = false
  where id = auth.uid() and must_change_password;
  if not found then
    raise exception 'No forced password change is pending' using errcode = '22023';
  end if;
  delete from public.forced_password_change_hashes where user_id = auth.uid();
end;
$$;

revoke all on function public.complete_forced_password_change() from public, anon;
grant execute on function public.complete_forced_password_change() to authenticated;

alter table public.bookings
  add column if not exists role_key_used text not null default 'customer',
  add column if not exists role_name_used text not null default 'Customer',
  add column if not exists role_discount_percent numeric(5, 2) not null default 0,
  add column if not exists service_unit_price_used numeric(10, 2) not null default 0;

alter table public.bookings
  drop constraint if exists bookings_role_discount_percent_check,
  drop constraint if exists bookings_service_unit_price_used_check;

alter table public.bookings
  add constraint bookings_role_discount_percent_check
    check (role_discount_percent between 0 and 100),
  add constraint bookings_service_unit_price_used_check
    check (service_unit_price_used >= 0);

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

create or replace function public.apply_booking_role_pricing()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  current_role text := 'customer';
  current_role_name text := 'Customer';
  current_discount numeric := 0;
  base_price numeric;
begin
  if tg_op <> 'INSERT' then return new; end if;

  if auth.uid() is not null then
    select profile.role, role_row.display_name, role_row.discount_percent
    into current_role, current_role_name, current_discount
    from public.profiles as profile
    join public.roles as role_row on role_row.key = profile.role
    where profile.id = auth.uid() and profile.is_active and not profile.must_change_password;
    if not found then
      raise exception 'This account cannot make bookings' using errcode = '42501';
    end if;
  else
    select role_row.key, role_row.display_name, 0::numeric
    into current_role, current_role_name, current_discount
    from public.roles as role_row
    where role_row.key = 'customer';
  end if;

  select service.price into base_price
  from public.services as service
  where service.id = new.service_id and service.is_active;
  if base_price is null then
    raise exception 'The selected service is unavailable' using errcode = '23514';
  end if;

  new.role_key_used := current_role;
  new.role_name_used := current_role_name;
  new.role_discount_percent := current_discount;
  new.service_unit_price_used := round(base_price * (1 - current_discount / 100), 2);
  new.quoted_amount := round(
    new.service_unit_price_used *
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

drop policy if exists "Users can read their own profile" on public.profiles;
create policy "Users can read their own profile"
  on public.profiles for select to authenticated
  using (id = (select auth.uid()) or (select public.is_admin()));

grant select on public.profiles to authenticated;
revoke all on public.profiles from anon;

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    begin
      alter publication supabase_realtime add table public.roles;
    exception when duplicate_object then
      null;
    end;
    begin
      alter publication supabase_realtime add table public.profiles;
    exception when duplicate_object then
      null;
    end;
  end if;
end;
$$;
