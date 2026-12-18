-- Run as the Supabase project owner against a migrated test database.
-- All account, service, booking, and audit changes are rolled back.
begin;

create temporary table role_service_test_context (
  admin_id uuid not null,
  target_id uuid not null,
  original_role text not null,
  full_name text not null,
  mobile text not null,
  customer_service_id uuid not null,
  staff_service_id uuid not null,
  staff_role_id uuid not null,
  admin_role_id uuid not null,
  original_service_name text not null,
  original_service_description text not null,
  original_service_price numeric not null,
  original_service_active boolean not null,
  test_service_name text not null,
  booking_date date not null,
  booking_start time not null
) on commit drop;

insert into role_service_test_context
select admin_account.id,
       member.id,
       member.role,
       member.full_name,
       member.mobile,
       walk_in.id,
       staff_service.id,
       staff_role.id,
       admin_role.id,
       staff_service.name,
       staff_service.description,
       staff_service.price,
       staff_service.is_active,
       'Atomic role service test ' || gen_random_uuid()::text,
       booking_slot.booking_date,
       booking_slot.open_time
from public.profiles as admin_account
cross join lateral (
  select id, role, full_name, mobile
  from public.profiles
  where role <> 'admin' and is_active and not must_change_password
  order by created_at
  limit 1
) as member
join public.roles as customer_role on customer_role.key = 'customer'
join public.services as walk_in on walk_in.id = customer_role.service_id
join public.roles as staff_role on staff_role.key = 'staff'
join public.services as staff_service on staff_service.id = staff_role.service_id
join public.roles as admin_role on admin_role.key = 'admin'
cross join lateral (
  select (current_date + candidate.day_offset::integer)::date as booking_date, hours.open_time
  from generate_series(30, 400) as candidate(day_offset)
  join public.business_hours as hours
    on hours.day_of_week = extract(dow from current_date + candidate.day_offset::integer)::smallint
  where not hours.is_closed
    and hours.close_time >= hours.open_time + interval '1 hour'
    and not exists (
      select 1
      from public.bookings as booking
      where booking.booking_date = current_date + candidate.day_offset::integer
        and booking.court_number = 7
        and booking.start_time < hours.open_time + interval '1 hour'
        and booking.end_time > hours.open_time
        and booking.status in ('pending', 'approved')
    )
  order by candidate.day_offset
  limit 1
) as booking_slot
where admin_account.role = 'admin'
  and admin_account.is_active
  and not admin_account.must_change_password
order by admin_account.created_at
limit 1;

grant select on role_service_test_context to anon, authenticated, service_role;

do $$
begin
  if not exists (select 1 from role_service_test_context) then
    raise exception 'Role/service checks require an active admin, non-admin account, and booking slot';
  end if;
  if exists (
    select service_id from public.roles
    where service_id is not null
    group by service_id
    having count(*) > 1
  ) then
    raise exception 'A service is linked to more than one role';
  end if;
  if not exists (
    select 1 from pg_constraint
    where conname = 'roles_service_id_key'
      and conrelid = 'public.roles'::regclass
      and contype = 'u'
  ) or not exists (
    select 1 from pg_constraint
    where conname = 'roles_service_id_fkey'
      and conrelid = 'public.roles'::regclass
      and contype = 'f'
  ) then
    raise exception 'The unique service link or foreign key constraint is missing';
  end if;
  if not exists (
    select 1 from public.roles role_row
    join public.services service on service.id = role_row.service_id
    where role_row.key = 'customer' and service.name = 'Walk-in'
  ) or not exists (
    select 1 from public.roles role_row
    join public.services service on service.id = role_row.service_id
    where role_row.key = 'staff' and service.name = 'Staff Rate'
  ) or not exists (
    select 1 from public.roles role_row
    join public.services service on service.id = role_row.service_id
    where role_row.key = 'club_tenant_hotel_guest'
      and service.name = 'Club / Tenant / Hotel Guest'
  ) or not exists (
    select 1 from public.roles role_row
    join public.services service on service.id = role_row.service_id
    where role_row.key = 'table_racket' and service.name = 'Table / Racket Play'
  ) or exists (
    select 1 from public.roles where key = 'admin' and service_id is not null
  ) then
    raise exception 'The seeded system role/service links are incorrect';
  end if;
end;
$$;

set local role service_role;
select public.admin_manage_account(
  context.admin_id,
  context.target_id,
  context.full_name,
  context.mobile,
  'staff',
  true,
  'update',
  false
)
from role_service_test_context as context;
reset role;

set local role authenticated;
select set_config('request.jwt.claim.sub', context.admin_id::text, true)
from role_service_test_context as context;

do $$
declare
  context role_service_test_context%rowtype;
  rate record;
  invalid_update_rejected boolean := false;
  auto_token text := substr(replace(gen_random_uuid()::text, '-', ''), 1, 12);
  auto_name text;
  auto_role_key text;
  auto_role_id uuid;
  auto_service_id uuid;
  reverse_name text;
  reverse_role_id uuid;
  reverse_service_id uuid;
begin
  select * into context from role_service_test_context;
  auto_name := 'Auto Match ' || auto_token;
  auto_role_key := 'auto_match_' || auto_token;
  reverse_name := 'Role Before Service ' || auto_token;

  select * into rate
  from public.get_booking_rate(context.staff_service_id);
  if rate.is_authorized then
    raise exception 'An admin account received Staff Rate without a linked role';
  end if;
  select * into rate
  from public.get_booking_rate(context.customer_service_id);
  if not rate.is_authorized then
    raise exception 'An admin account was denied the public Walk-in service';
  end if;

  if (select count(distinct service_id) from public.roles where service_id is not null)
     <> (select count(*) from public.roles where service_id is not null) then
    raise exception 'Role/service links are not one-to-one';
  end if;

  perform public.update_role_service(
    context.staff_role_id,
    null,
    context.test_service_name,
    'Transactional description',
    321.50,
    true
  );
  if not exists (
    select 1 from public.roles role_row
    join public.services service on service.id = role_row.service_id
    where role_row.id = context.staff_role_id
      and service.name = context.test_service_name
      and service.description = 'Transactional description'
      and service.price = 321.50
      and service.is_active
  ) then
    raise exception 'The role/service update was not committed atomically';
  end if;
  if not exists (
    select 1 from public.audit_logs
    where entity_type = 'service'
      and entity_id = context.staff_service_id::text
      and action = 'service_updated'
      and details->'before'->>'name' = context.original_service_name
      and details->'after'->>'name' = context.test_service_name
  ) then
    raise exception 'Service update audit does not contain before/after values';
  end if;

  begin
    perform public.update_role_service(
      context.staff_role_id, null, context.test_service_name,
      'Invalid update', -1, false
    );
  exception when invalid_parameter_value then
    invalid_update_rejected := true;
  end;
  if not invalid_update_rejected or not exists (
    select 1 from public.services
    where id = context.staff_service_id
      and name = context.test_service_name
      and price = 321.50
      and is_active
  ) then
    raise exception 'Invalid service input changed the linked record';
  end if;

  select * into rate
  from public.get_booking_rate(context.staff_service_id);
  if not rate.is_authorized or rate.service_unit_price <> 321.50 then
    raise exception 'A staff account did not receive its linked rate';
  end if;

  if to_regprocedure('public.admin_set_role_service(uuid,uuid)') is not null then
    raise exception 'Manual role-service linking is still exposed';
  end if;

  auto_service_id := public.admin_create_service(
    auto_name, 'Auto-linked service', 333, 60, false, null, 20
  );
  auto_role_id := public.admin_create_role(
    auto_role_key,
    lower(replace(auto_name, ' ', '-')),
    'Auto-linked role',
    false,
    null,
    true,
    21
  );
  if not exists (
    select 1 from public.roles
    where id = auto_role_id and service_id = auto_service_id
  ) then
    raise exception 'A role was not auto-linked to its same-name service';
  end if;
  if not exists (
    select 1 from public.audit_logs
    where entity_type = 'role'
      and entity_id = auto_role_key
      and action = 'role_updated'
      and details->'after'->>'service_id' = auto_service_id::text
  ) then
    raise exception 'An automatic role-service link was not audited';
  end if;

  reverse_role_id := public.admin_create_role(
    'reverse_match_' || auto_token,
    lower(replace(reverse_name, ' ', '-')),
    'Role created first',
    false,
    null,
    true,
    22
  );
  reverse_service_id := public.admin_create_service(
    upper(reverse_name), 'Service created second', 444, 60, false, null, 23
  );
  if not exists (
    select 1 from public.roles
    where id = reverse_role_id and service_id = reverse_service_id
  ) then
    raise exception 'A same-name service was not auto-linked to its existing role';
  end if;

  begin
    perform public.admin_delete_custom_role(context.admin_role_id, 'unlink');
    raise exception 'The admin role was deleted';
  exception when check_violation then
    null;
  end;
  if not exists (select 1 from public.roles where id = context.admin_role_id) then
    raise exception 'System role deletion protection failed';
  end if;
end;
$$;

select public.update_role_service(
  context.staff_role_id,
  null,
  context.test_service_name,
  'Transactional description',
  321.50,
  false
)
from role_service_test_context as context;

select set_config('request.jwt.claim.sub', '', true);
set local role anon;

do $$
declare
  context role_service_test_context%rowtype;
  inactive_rate_rejected boolean := false;
begin
  select * into context from role_service_test_context;
  if not exists (
    select 1
    from public.services
    where id = context.staff_service_id
      and not is_active
      and name = context.test_service_name
  ) then
    raise exception 'A linked inactive service is not readable for its locked booking card';
  end if;

  begin
    perform public.get_booking_rate(context.staff_service_id);
  exception when invalid_parameter_value then
    inactive_rate_rejected := true;
  end;
  if not inactive_rate_rejected then
    raise exception 'An inactive linked service was authorized';
  end if;
end;
$$;

reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub', context.admin_id::text, true)
from role_service_test_context as context;
select public.update_role_service(
  context.staff_role_id,
  null,
  context.test_service_name,
  'Transactional description',
  321.50,
  true
)
from role_service_test_context as context;
select set_config('request.jwt.claim.sub', '', true);
set local role anon;

do $$
declare
  context role_service_test_context%rowtype;
  rate record;
  wrong_rate record;
  guest_booking_id uuid;
begin
  select * into context from role_service_test_context;
  select * into rate from public.get_booking_rate(context.customer_service_id);
  if not rate.is_authorized then
    raise exception 'Guests must be able to book Walk-in';
  end if;
  select * into wrong_rate from public.get_booking_rate(context.staff_service_id);
  if wrong_rate.is_authorized then
    raise exception 'A guest received authorization for Staff Rate';
  end if;

  insert into public.bookings (
    customer_name, customer_email, customer_phone, service_id, court_number,
    booking_date, start_time, end_time
  )
  values (
    'Role Service Guest Test', 'role-service-guest-test@example.invalid', '09170000001',
    context.customer_service_id, 6, context.booking_date, context.booking_start,
    context.booking_start + interval '1 hour'
  )
  returning id into guest_booking_id;

  if not exists (
    select 1 from public.bookings
    where id = guest_booking_id
      and service_name_used = 'Walk-in'
      and role_key_used = 'customer'
      and role_name_used = 'Walk-in'
      and service_unit_price_used = (select price from public.services where id = context.customer_service_id)
  ) then
    raise exception 'Guest Walk-in booking did not snapshot service, role, and final price';
  end if;

  begin
    insert into public.bookings (
      customer_name, customer_email, customer_phone, service_id, court_number,
      booking_date, start_time, end_time
    )
    values (
      'Unauthorized Guest Test', 'role-service-unauthorized@example.invalid', '09170000002',
      context.staff_service_id, 5, context.booking_date, context.booking_start,
      context.booking_start + interval '1 hour'
    );
    raise exception 'A guest booked Staff Rate directly';
  exception when insufficient_privilege then
    null;
  end;

  begin
    perform public.create_booking(
      'Unauthorized RPC Test',
      'role-service-unauthorized-rpc@example.invalid',
      '09170000005',
      context.staff_service_id,
      4,
      context.booking_date,
      context.booking_start,
      context.booking_start + interval '1 hour',
      '',
      gen_random_uuid()
    );
    raise exception 'A guest called the booking RPC for Staff Rate';
  exception when insufficient_privilege then
    null;
  end;
end;
$$;

reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub', context.target_id::text, true)
from role_service_test_context as context;

do $$
declare
  context role_service_test_context%rowtype;
  rate record;
  denied boolean := false;
  booking_id uuid;
begin
  select * into context from role_service_test_context;
  select * into rate from public.get_booking_rate(context.staff_service_id);
  if not rate.is_authorized then
    raise exception 'A staff account was denied its linked service';
  end if;

  select * into rate from public.get_booking_rate(context.customer_service_id);
  if not rate.is_authorized then
    raise exception 'Walk-in must remain open to authenticated accounts';
  end if;

  select * into rate
  from public.get_booking_rate((
    select service.id
    from public.roles role_row
    join public.services service on service.id = role_row.service_id
    where role_row.key = 'club_tenant_hotel_guest'
  ));
  if rate.is_authorized then
    raise exception 'A staff account received the club/tenant rate';
  end if;

  begin
    insert into public.bookings (
      customer_name, customer_email, customer_phone, service_id, court_number,
      booking_date, start_time, end_time
    )
    values (
      'Wrong Role Test', 'role-service-wrong-role@example.invalid', '09170000003',
      (select service.id
       from public.roles role_row
       join public.services service on service.id = role_row.service_id
       where role_row.key = 'club_tenant_hotel_guest'),
      4, context.booking_date, context.booking_start,
      context.booking_start + interval '1 hour'
    )
    returning id into booking_id;
  exception when insufficient_privilege then
    denied := true;
  end;
  if not denied then
    raise exception 'The booking insert trigger allowed a wrong-role booking';
  end if;

  perform public.create_booking(
    'Staff Role Test', 'role-service-staff@example.invalid', '09170000004',
    context.staff_service_id, 3, context.booking_date, context.booking_start,
    context.booking_start + interval '1 hour', '', gen_random_uuid()
  );
  select id into booking_id from public.bookings
  where customer_email = 'role-service-staff@example.invalid'
    and booking_date = context.booking_date;

  if not exists (
    select 1 from public.bookings
    where id = booking_id
      and service_name_used = context.test_service_name
      and role_key_used = 'staff'
      and service_unit_price_used = 321.50
      and quoted_amount = 321.50
  ) then
    raise exception 'Staff booking did not snapshot the current service rate';
  end if;

  perform set_config('request.jwt.claim.sub', context.admin_id::text, true);
  perform public.update_role_service(
    context.staff_role_id,
    null,
    'Post booking service edit',
    'This edit must not change the existing booking snapshot',
    400,
    true
  );
  if not exists (
    select 1 from public.bookings
    where id = booking_id
      and service_name_used = context.test_service_name
      and role_key_used = 'staff'
      and service_unit_price_used = 321.50
      and quoted_amount = 321.50
  ) then
    raise exception 'A service edit changed the existing booking price snapshot';
  end if;
end;
$$;

reset role;
set local role service_role;
select public.admin_manage_account(
  context.admin_id,
  context.target_id,
  context.full_name,
  context.mobile,
  'staff',
  false,
  'update',
  false
)
from role_service_test_context as context;
reset role;

set local role authenticated;
select set_config('request.jwt.claim.sub', context.target_id::text, true)
from role_service_test_context as context;

do $$
declare
  context role_service_test_context%rowtype;
  denied boolean := false;
begin
  select * into context from role_service_test_context;
  begin
    perform public.get_booking_rate(context.staff_service_id);
  exception when insufficient_privilege then
    denied := true;
  end;
  if not denied then
    raise exception 'A disabled account received a booking rate';
  end if;

  denied := false;
  begin
    perform public.create_booking(
      'Disabled Account Test',
      'role-service-disabled@example.invalid',
      '09170000006',
      context.staff_service_id,
      2,
      context.booking_date,
      context.booking_start,
      context.booking_start + interval '1 hour',
      '',
      gen_random_uuid()
    );
  exception when insufficient_privilege then
    denied := true;
  end;
  if not denied then
    raise exception 'A disabled account called the booking RPC successfully';
  end if;
end;
$$;

rollback;
