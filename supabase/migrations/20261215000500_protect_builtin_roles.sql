create or replace function public.protect_builtin_role_keys()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if tg_op = 'DELETE' and old.key in ('customer', 'admin', 'staff') then
    raise exception 'Built-in roles cannot be deleted'
      using errcode = '23514';
  end if;
  if tg_op = 'UPDATE'
    and old.key in ('customer', 'admin', 'staff')
    and new.key is distinct from old.key then
    raise exception 'Built-in role keys cannot be renamed'
      using errcode = '23514';
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;

drop trigger if exists roles_protect_builtin_keys on public.roles;
create trigger roles_protect_builtin_keys
before update of key or delete on public.roles
for each row execute function public.protect_builtin_role_keys();
