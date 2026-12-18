-- Run as the Supabase project owner against a migrated test database.
-- All account edits and audit rows are rolled back.
begin;

create temporary table account_management_test_context (
  admin_id uuid not null,
  target_id uuid not null,
  original_role text not null,
  next_role text not null
) on commit drop;

insert into account_management_test_context (admin_id, target_id, original_role, next_role)
select admin_account.id, customer_account.id, customer_account.role,
  case when customer_account.role = 'customer' then 'staff' else 'customer' end
from public.profiles as admin_account
cross join lateral (
  select id, role
  from public.profiles
  where role <> 'admin' and is_active
  order by created_at
  limit 1
) as customer_account
where admin_account.role = 'admin'
  and admin_account.is_active
  and not admin_account.must_change_password
order by admin_account.created_at
limit 1;

grant select on account_management_test_context to authenticated, service_role;

do $$
begin
  if not exists (select 1 from account_management_test_context) then
    raise exception 'The account management checks require an active customer and admin profile';
  end if;
end;
$$;

select set_config(
  'request.jwt.claim.sub',
  (select target_id::text from account_management_test_context),
  true
);
set local role authenticated;

do $$
declare
  affected_rows integer;
begin
  update public.roles
  set display_name = 'Unauthorized role change'
  where key = 'customer';
  get diagnostics affected_rows = row_count;
  if affected_rows <> 0 then
    raise exception 'A non-admin modified a role';
  end if;

  begin
    insert into public.roles (key, display_name) values ('unauthorized', 'Unauthorized');
    raise exception 'A non-admin created a role';
  exception when insufficient_privilege then
    null;
  end;

  begin
    update public.profiles set role = 'admin' where id = auth.uid();
    raise exception 'A non-admin modified an account role';
  exception when insufficient_privilege then
    null;
  end;

  begin
    perform public.admin_manage_account(
      auth.uid(), auth.uid(), 'Test Account', '09171234567',
      'customer', true, 'update', false
    );
    raise exception 'A non-admin invoked the account management function';
  exception when insufficient_privilege then
    null;
  end;
end;
$$;

reset role;

set local role service_role;
select public.admin_manage_account(
  context.admin_id,
  context.target_id,
  'Account Test',
  '09171234567',
  context.next_role,
  true,
  'update',
  false
)
from account_management_test_context as context;
reset role;

do $$
declare
  context account_management_test_context%rowtype;
begin
  select * into context from account_management_test_context;
  if not exists (
    select 1 from public.audit_logs
    where actor_id = context.admin_id
      and entity_type = 'account'
      and entity_id = context.target_id::text
      and action = 'account_role_changed'
      and details->>'old_role' = context.original_role
      and details->>'new_role' = context.next_role
  ) then
    raise exception 'A role change did not create its audit row';
  end if;
end;
$$;

set local role service_role;
select public.admin_manage_account(
  context.admin_id,
  context.target_id,
  'Account Test',
  '09171234567',
  context.original_role,
  true,
  'update',
  false
)
from account_management_test_context as context;
reset role;

do $$
declare
  context account_management_test_context%rowtype;
  active_admin_count integer;
begin
  select * into context from account_management_test_context;
  select count(*) into active_admin_count
  from public.profiles
  where role = 'admin' and is_active;

  begin
    perform public.admin_manage_account(
      context.admin_id, context.admin_id, 'Administrator Test',
      '09171234567', 'customer', true, 'update', false
    );
    raise exception 'An administrator was able to remove their own administrator access';
  exception when insufficient_privilege or check_violation then
    if not exists (
      select 1 from public.profiles
      where id = context.admin_id and role = 'admin' and is_active
    ) then
      raise exception 'The last administrator was removed (active admins before attempt: %)', active_admin_count;
    end if;
  end;
end;
$$;

rollback;
