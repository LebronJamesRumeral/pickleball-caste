create extension if not exists btree_gist;

create type public.booking_status as enum ('pending', 'approved', 'declined', 'cancelled');

create table public.services (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  duration_minutes integer not null check (duration_minutes > 0),
  price numeric(10, 2) not null check (price >= 0),
  is_active boolean not null default true
);

create table public.business_hours (
  day_of_week smallint primary key check (day_of_week between 0 and 6),
  open_time time not null,
  close_time time not null,
  is_closed boolean not null default false,
  check (is_closed or open_time < close_time)
);

create table public.blocked_dates (
  date date primary key,
  reason text
);

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  role text not null default 'customer' check (role in ('customer', 'admin')),
  created_at timestamptz not null default now()
);

create table public.bookings (
  id uuid primary key default gen_random_uuid(),
  customer_name text not null check (length(trim(customer_name)) between 2 and 80),
  customer_email text not null check (length(trim(customer_email)) <= 254),
  customer_phone text not null check (length(trim(customer_phone)) between 7 and 32),
  service_id uuid not null references public.services (id),
  court_number smallint not null check (court_number between 1 and 7),
  booking_date date not null,
  start_time time not null,
  end_time time not null,
  status public.booking_status not null default 'pending',
  notes text not null default '' check (length(notes) <= 300),
  customer_access_token uuid not null unique default gen_random_uuid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (start_time < end_time),
  exclude using gist (
    court_number with =,
    tsrange(booking_date + start_time, booking_date + end_time, '[)') with &&
  ) where (status in ('pending', 'approved'))
);

create index bookings_booking_date_idx on public.bookings (booking_date);
create index bookings_status_idx on public.bookings (status);
create index bookings_date_status_idx on public.bookings (booking_date, status);
create unique index bookings_pending_email_slot_idx
  on public.bookings (booking_date, lower(customer_email), start_time)
  where (status in ('pending', 'approved'));
create unique index bookings_pending_phone_slot_idx
  on public.bookings (booking_date, regexp_replace(customer_phone, '[^0-9]', '', 'g'), start_time)
  where (status in ('pending', 'approved'));

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.profiles
    where id = (select auth.uid()) and role = 'admin'
  );
$$;

create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

create or replace function public.validate_booking()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare
  hours public.business_hours%rowtype;
begin
  if tg_op = 'UPDATE'
    and new.status in ('declined', 'cancelled')
    and new.booking_date = old.booking_date
    and new.start_time = old.start_time
    and new.end_time = old.end_time
    and new.service_id = old.service_id
    and new.court_number = old.court_number then
    return new;
  end if;

  if new.booking_date < (now() at time zone 'Asia/Manila')::date
    or (
      new.booking_date = (now() at time zone 'Asia/Manila')::date
      and new.start_time <= (now() at time zone 'Asia/Manila')::time
    ) then
    raise exception 'Booking date and time must be in the future'
      using errcode = '22007';
  end if;

  if exists (select 1 from public.blocked_dates where date = new.booking_date) then
    raise exception 'This date is blocked'
      using errcode = '23514';
  end if;

  select * into hours
  from public.business_hours
  where day_of_week = extract(dow from new.booking_date)::smallint;

  if not found or hours.is_closed
    or new.start_time < hours.open_time
    or new.end_time > hours.close_time then
    raise exception 'Booking must fit within business hours'
      using errcode = '23514';
  end if;

  if not exists (
    select 1 from public.services
    where id = new.service_id and is_active
  ) then
    raise exception 'The selected service is unavailable'
      using errcode = '23514';
  end if;

  return new;
end;
$$;

create or replace function public.create_profile_for_new_user()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  insert into public.profiles (id) values (new.id)
  on conflict (id) do nothing;
  return new;
end;
$$;

create or replace function public.broadcast_booking_changes()
returns trigger
language plpgsql
security definer
set search_path = public, realtime, pg_temp
as $$
declare
  payload jsonb;
begin
  payload := jsonb_build_object(
    'booking_date', new.booking_date,
    'start_time', new.start_time,
    'end_time', new.end_time,
    'court_number', new.court_number,
    'status', new.status
  );

  perform realtime.send(
    payload,
    'availability_changed',
    'availability:' || new.booking_date::text,
    false
  );

  if tg_op = 'UPDATE' and old.booking_date <> new.booking_date then
    perform realtime.send(
      jsonb_build_object('booking_date', old.booking_date),
      'availability_changed',
      'availability:' || old.booking_date::text,
      false
    );
  end if;

  perform realtime.send(
    jsonb_build_object(
      'booking_date', new.booking_date,
      'start_time', new.start_time,
      'end_time', new.end_time,
      'status', new.status
    ),
    'booking_status_changed',
    'booking-status:' || new.customer_access_token::text,
    false
  );

  return new;
end;
$$;

create trigger bookings_set_updated_at
before update on public.bookings
for each row execute function public.set_updated_at();

create trigger bookings_validate
before insert or update of service_id, court_number, booking_date, start_time, end_time, status
on public.bookings
for each row execute function public.validate_booking();

create trigger bookings_broadcast_changes
after insert or update of booking_date, start_time, end_time, court_number, status
on public.bookings
for each row execute function public.broadcast_booking_changes();

create trigger on_auth_user_created
after insert on auth.users
for each row execute function public.create_profile_for_new_user();

create or replace function public.get_public_availability(p_date date)
returns table (
  booking_date date,
  start_time time,
  end_time time,
  status public.booking_status,
  court_number smallint
)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select b.booking_date, b.start_time, b.end_time, b.status, b.court_number
  from public.bookings b
  where b.booking_date = p_date
    and b.status in ('pending', 'approved')
  order by b.start_time, b.court_number;
$$;

create or replace function public.get_booking_status(p_access_token uuid)
returns table (
  booking_date date,
  start_time time,
  end_time time,
  status public.booking_status
)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select b.booking_date, b.start_time, b.end_time, b.status
  from public.bookings b
  where b.customer_access_token = p_access_token;
$$;

alter table public.services enable row level security;
alter table public.business_hours enable row level security;
alter table public.blocked_dates enable row level security;
alter table public.bookings enable row level security;
alter table public.profiles enable row level security;

create policy "Public can read active services"
  on public.services for select to anon, authenticated
  using (is_active or (select public.is_admin()));
create policy "Admins can manage services"
  on public.services for all to authenticated
  using ((select public.is_admin()))
  with check ((select public.is_admin()));

create policy "Public can read business hours"
  on public.business_hours for select to anon, authenticated
  using (true);
create policy "Admins can manage business hours"
  on public.business_hours for all to authenticated
  using ((select public.is_admin()))
  with check ((select public.is_admin()));

create policy "Public can read blocked dates"
  on public.blocked_dates for select to anon, authenticated
  using (true);
create policy "Admins can manage blocked dates"
  on public.blocked_dates for all to authenticated
  using ((select public.is_admin()))
  with check ((select public.is_admin()));

create policy "Public can create pending bookings"
  on public.bookings for insert to anon, authenticated
  with check (status = 'pending');
create policy "Admins can read bookings"
  on public.bookings for select to authenticated
  using ((select public.is_admin()));
create policy "Admins can update bookings"
  on public.bookings for update to authenticated
  using ((select public.is_admin()))
  with check ((select public.is_admin()));

create policy "Users can read their own profile"
  on public.profiles for select to authenticated
  using (id = (select auth.uid()) or (select public.is_admin()));

grant usage on schema public to anon, authenticated;
grant select on public.services, public.business_hours, public.blocked_dates to anon, authenticated;
revoke all on public.bookings from anon, authenticated;
grant insert (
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
) on public.bookings to anon, authenticated;
grant select, update on public.bookings to authenticated;
grant select on public.profiles to authenticated;
grant execute on function public.get_public_availability(date) to anon, authenticated;
grant execute on function public.get_booking_status(uuid) to anon, authenticated;
grant execute on function public.is_admin() to anon, authenticated;

insert into public.services (name, duration_minutes, price)
values
  ('Club / Tenant / Hotel Guest', 60, 500),
  ('Staff Rate', 60, 250),
  ('Table / Racket Play', 60, 250),
  ('Walk-in', 60, 600)
on conflict (name) do update
set duration_minutes = excluded.duration_minutes,
    price = excluded.price,
    is_active = true;

insert into public.business_hours (day_of_week, open_time, close_time, is_closed)
values
  (0, '06:00', '24:00', false),
  (1, '06:00', '24:00', false),
  (2, '06:00', '24:00', false),
  (3, '06:00', '24:00', false),
  (4, '06:00', '24:00', false),
  (5, '06:00', '24:00', false),
  (6, '06:00', '24:00', false)
on conflict (day_of_week) do update
set open_time = excluded.open_time,
    close_time = excluded.close_time,
    is_closed = excluded.is_closed;

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    begin
      alter publication supabase_realtime add table public.bookings;
    exception when duplicate_object then
      null;
    end;
  end if;
end
$$;

-- After creating the first staff account, promote it with:
-- update public.profiles set role = 'admin'
-- where id = (select id from auth.users where email = 'admin@example.com');
