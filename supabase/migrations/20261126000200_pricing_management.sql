alter table public.services
  add column if not exists description text not null default '',
  add column if not exists sort_order smallint not null default 0;

update public.services
set description = case name
  when 'Club / Tenant / Hotel Guest' then 'Your home court, any day of the week'
  when 'Staff Rate' then 'ID must be presented'
  when 'Table / Racket Play' then 'Includes 2 paddles and 1 ball'
  when 'Walk-in' then 'Subject to court availability'
  else description
end,
sort_order = case name
  when 'Club / Tenant / Hotel Guest' then 1
  when 'Staff Rate' then 2
  when 'Table / Racket Play' then 3
  when 'Walk-in' then 4
  else sort_order
end;

create table public.pricing_settings (
  id boolean primary key default true check (id),
  paddle_rental_price numeric(10, 2) not null default 100 check (paddle_rental_price >= 0),
  pickleballs_price numeric(10, 2) not null default 80 check (pickleballs_price >= 0),
  updated_at timestamptz not null default now()
);

alter table public.pricing_settings enable row level security;

create trigger pricing_settings_set_updated_at
before update on public.pricing_settings
for each row execute function public.set_updated_at();

create policy "Public can read pricing settings"
  on public.pricing_settings for select to anon, authenticated
  using (true);

create policy "Admins can manage pricing settings"
  on public.pricing_settings for all to authenticated
  using ((select public.is_admin()))
  with check ((select public.is_admin()));

grant select on public.pricing_settings to anon, authenticated;
grant insert, update, delete on public.pricing_settings to authenticated;
grant update (price) on public.services to authenticated;

insert into public.pricing_settings (id, paddle_rental_price, pickleballs_price)
values (true, 100, 80)
on conflict (id) do nothing;

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    begin
      alter publication supabase_realtime add table public.services;
    exception when duplicate_object then
      null;
    end;
    begin
      alter publication supabase_realtime add table public.pricing_settings;
    exception when duplicate_object then
      null;
    end;
  end if;
end
$$;
