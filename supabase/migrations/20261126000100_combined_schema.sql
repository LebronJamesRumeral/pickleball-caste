-- Combined Supabase schema migration
-- Applies the complete application database, storage, authentication, and operations setup.

create extension if not exists btree_gist;

create type public.booking_status as enum ('pending', 'approved', 'declined', 'cancelled', 'expired');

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
  email text,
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
  insert into public.profiles (id, email)
  values (new.id, new.email)
  on conflict (id) do update
    set email = excluded.email;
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


create extension if not exists pg_cron with schema pg_catalog;

alter table public.bookings
  add column if not exists expires_at timestamptz,
  add column if not exists cancellation_reason text,
  add column if not exists quoted_amount numeric(10, 2);

update public.bookings
set expires_at = created_at + interval '15 minutes'
where status = 'pending' and expires_at is null;

update public.bookings as booking
set quoted_amount = round(
  service.price *
  (extract(epoch from (booking.end_time - booking.start_time)) / 3600)::numeric,
  2
)
from public.services as service
where service.id = booking.service_id
  and booking.quoted_amount is null;

alter table public.bookings
  alter column expires_at set default (now() + interval '15 minutes'),
  alter column quoted_amount set not null;

alter table public.bookings
  drop constraint if exists bookings_cancellation_reason_check;

alter table public.bookings
  add constraint bookings_cancellation_reason_check
    check (cancellation_reason is null or cancellation_reason in ('admin', 'customer', 'pending_timeout')),
  add constraint bookings_quoted_amount_check check (quoted_amount >= 0);

create table if not exists public.court_settings (
  court_number smallint primary key check (court_number between 1 and 7),
  is_open boolean not null default true,
  closure_reason text,
  updated_by uuid references auth.users (id) on delete set null,
  updated_at timestamptz not null default now()
);

insert into public.court_settings (court_number)
select court_number
from generate_series(1, 7) as court_number
on conflict (court_number) do nothing;

alter table public.court_settings enable row level security;

drop policy if exists "Public can read court settings" on public.court_settings;
create policy "Public can read court settings"
  on public.court_settings for select to anon, authenticated
  using (true);

drop policy if exists "Admins can update court settings" on public.court_settings;
create policy "Admins can update court settings"
  on public.court_settings for update to authenticated
  using ((select public.is_admin()))
  with check ((select public.is_admin()));

grant select on public.court_settings to anon, authenticated;
grant update (is_open, closure_reason) on public.court_settings to authenticated;

create or replace function public.set_court_settings_metadata()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  new.updated_at := now();
  new.updated_by := auth.uid();
  if new.is_open then
    new.closure_reason := null;
  end if;
  return new;
end;
$$;

drop trigger if exists court_settings_set_metadata on public.court_settings;
create trigger court_settings_set_metadata
before update on public.court_settings
for each row execute function public.set_court_settings_metadata();

create table if not exists public.audit_logs (
  id bigint generated always as identity primary key,
  actor_id uuid references auth.users (id) on delete set null,
  actor_type text not null check (actor_type in ('customer', 'admin', 'system')),
  entity_type text not null check (entity_type in ('booking', 'court', 'payment')),
  entity_id text not null,
  action text not null,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists audit_logs_created_at_idx on public.audit_logs (created_at desc);
create index if not exists audit_logs_entity_idx on public.audit_logs (entity_type, entity_id, created_at desc);

alter table public.audit_logs enable row level security;

drop policy if exists "Admins can read audit logs" on public.audit_logs;
create policy "Admins can read audit logs"
  on public.audit_logs for select to authenticated
  using ((select public.is_admin()));

revoke all on public.audit_logs from anon, authenticated;
grant select on public.audit_logs to authenticated;

create or replace function public.audit_booking_change()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  audit_action text;
  actor_kind text;
begin
  actor_kind := case
    when auth.uid() is null and tg_op = 'INSERT' then 'customer'
    when auth.uid() is null then 'system'
    else 'admin'
  end;

  if tg_op = 'INSERT' then
    audit_action := 'booking_submitted';
    insert into public.audit_logs (actor_id, actor_type, entity_type, entity_id, action, details)
    values (
      auth.uid(), actor_kind, 'booking', new.id::text, audit_action,
      jsonb_build_object('booking_date', new.booking_date, 'start_time', new.start_time,
        'end_time', new.end_time, 'court_number', new.court_number, 'status', new.status)
    );
    return new;
  end if;

  if old.status is distinct from new.status then
    audit_action := 'booking_status_changed';
  elsif old.booking_date is distinct from new.booking_date
    or old.start_time is distinct from new.start_time
    or old.end_time is distinct from new.end_time
    or old.court_number is distinct from new.court_number then
    audit_action := 'booking_rescheduled';
  else
    return new;
  end if;

  insert into public.audit_logs (actor_id, actor_type, entity_type, entity_id, action, details)
  values (
    auth.uid(), actor_kind, 'booking', new.id::text, audit_action,
    jsonb_build_object(
      'old_status', old.status, 'new_status', new.status,
      'old_date', old.booking_date, 'new_date', new.booking_date,
      'old_start_time', old.start_time, 'new_start_time', new.start_time,
      'old_end_time', old.end_time, 'new_end_time', new.end_time,
      'old_court_number', old.court_number, 'new_court_number', new.court_number,
      'cancellation_reason', new.cancellation_reason
    )
  );
  return new;
end;
$$;

drop trigger if exists bookings_audit_changes on public.bookings;
create trigger bookings_audit_changes
after insert or update of status, booking_date, start_time, end_time, court_number
on public.bookings
for each row execute function public.audit_booking_change();

drop function if exists public.get_booking_status(uuid);
create function public.get_booking_status(p_access_token uuid)
returns table (
  booking_date date,
  start_time time,
  end_time time,
  status public.booking_status,
  cancellation_reason text,
  expires_at timestamptz
)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select b.booking_date, b.start_time, b.end_time, b.status, b.cancellation_reason, b.expires_at
  from public.bookings b
  where b.customer_access_token = p_access_token;
$$;

grant execute on function public.get_booking_status(uuid) to anon, authenticated;

create or replace function public.audit_court_change()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if old.is_open is distinct from new.is_open
    or old.closure_reason is distinct from new.closure_reason then
    insert into public.audit_logs (actor_id, actor_type, entity_type, entity_id, action, details)
    values (
      auth.uid(), 'admin', 'court',
      new.court_number::text,
      case when new.is_open then 'court_reopened' else 'court_closed' end,
      jsonb_build_object(
        'court_number', new.court_number,
        'is_open', new.is_open,
        'closure_reason', new.closure_reason
      )
    );
  end if;
  return new;
end;
$$;

drop trigger if exists court_settings_audit_changes on public.court_settings;
create trigger court_settings_audit_changes
after update on public.court_settings
for each row execute function public.audit_court_change();

create or replace function public.validate_booking()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare
  hours public.business_hours%rowtype;
begin
  if tg_op = 'UPDATE'
    and new.status in ('declined', 'cancelled', 'expired')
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

  if not exists (
    select 1 from public.court_settings
    where court_number = new.court_number and is_open
  ) then
    raise exception 'The selected court is unavailable'
      using errcode = '23514';
  end if;

  if tg_op = 'INSERT' then
    select round(
      service.price *
      (extract(epoch from (new.end_time - new.start_time)) / 3600)::numeric,
      2
    )
    into new.quoted_amount
    from public.services as service
    where service.id = new.service_id;
  end if;

  return new;
end;
$$;

create or replace function public.expire_pending_bookings()
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  expired_count integer;
begin
  update public.bookings
  set status = 'expired',
      cancellation_reason = 'pending_timeout'
  where status = 'pending'
    and expires_at <= now();

  get diagnostics expired_count = row_count;
  return expired_count;
end;
$$;

revoke all on function public.expire_pending_bookings() from public, anon, authenticated;

do $$
declare
  existing_job_id bigint;
begin
  select jobid into existing_job_id
  from cron.job
  where jobname = 'expire-pending-bookings';

  if existing_job_id is not null then
    perform cron.unschedule(existing_job_id);
  end if;

  perform cron.schedule(
    'expire-pending-bookings',
    '* * * * *',
    'select public.expire_pending_bookings();'
  );
end
$$;

create table if not exists public.booking_payments (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid not null unique references public.bookings (id) on delete cascade,
  amount numeric(10, 2) not null check (amount >= 0),
  payment_method text not null check (payment_method in ('qrph', 'cash', 'bank_transfer', 'other')),
  status text not null default 'proof_submitted'
    check (status in ('proof_submitted', 'verified', 'rejected')),
  provider_reference text,
  reviewed_by uuid references auth.users (id) on delete set null,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.booking_payment_proofs (
  id uuid primary key default gen_random_uuid(),
  payment_id uuid not null references public.booking_payments (id) on delete cascade,
  storage_path text not null unique,
  content_type text not null check (content_type in ('image/jpeg', 'image/png', 'image/webp', 'application/pdf')),
  file_size_bytes integer not null check (file_size_bytes between 1 and 5242880),
  uploaded_at timestamptz not null default now()
);

alter table public.booking_payments enable row level security;
alter table public.booking_payment_proofs enable row level security;

drop policy if exists "Admins can read payment records" on public.booking_payments;
create policy "Admins can read payment records"
  on public.booking_payments for select to authenticated
  using ((select public.is_admin()));

drop policy if exists "Admins can review payment records" on public.booking_payments;
create policy "Admins can review payment records"
  on public.booking_payments for update to authenticated
  using ((select public.is_admin()))
  with check ((select public.is_admin()));

drop policy if exists "Admins can read payment proofs" on public.booking_payment_proofs;
create policy "Admins can read payment proofs"
  on public.booking_payment_proofs for select to authenticated
  using ((select public.is_admin()));

revoke all on public.booking_payments, public.booking_payment_proofs from anon, authenticated;
grant select on public.booking_payments to authenticated;
grant update (status, provider_reference) on public.booking_payments to authenticated;
grant select on public.booking_payment_proofs to authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'payment-proofs', 'payment-proofs', false, 5242880,
  array['image/jpeg', 'image/png', 'image/webp', 'application/pdf']
)
on conflict (id) do update
set public = false,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

create or replace function public.can_upload_booking_proof(p_access_token text)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.bookings
    where customer_access_token::text = p_access_token
      and status = 'pending'
      and expires_at > now()
  );
$$;

grant execute on function public.can_upload_booking_proof(text) to anon, authenticated;

drop policy if exists "Customers can upload proof for pending bookings" on storage.objects;
create policy "Customers can upload proof for pending bookings"
  on storage.objects for insert to anon, authenticated
  with check (
    bucket_id = 'payment-proofs'
    and public.can_upload_booking_proof((storage.foldername(name))[1])
  );

drop policy if exists "Admins can read payment proof files" on storage.objects;
create policy "Admins can read payment proof files"
  on storage.objects for select to authenticated
  using (bucket_id = 'payment-proofs' and (select public.is_admin()));

create or replace function public.submit_booking_payment_proof(
  p_access_token uuid,
  p_storage_path text,
  p_content_type text,
  p_file_size_bytes integer,
  p_payment_method text default 'qrph'
)
returns uuid
language plpgsql
security definer
set search_path = public, storage, pg_temp
as $$
declare
  target_booking public.bookings%rowtype;
  payment_id uuid;
  payment_amount numeric(10, 2);
begin
  if p_content_type not in ('image/jpeg', 'image/png', 'image/webp', 'application/pdf')
    or p_file_size_bytes not between 1 and 5242880
    or p_payment_method not in ('qrph', 'cash', 'bank_transfer', 'other')
    or p_storage_path not like p_access_token::text || '/%' then
    raise exception 'Invalid payment proof metadata'
      using errcode = '22023';
  end if;

  select * into target_booking
  from public.bookings
  where customer_access_token = p_access_token
  for update;

  if not found or target_booking.status <> 'pending'
    or target_booking.expires_at <= now() then
    raise exception 'Booking is not eligible for payment proof submission'
      using errcode = '22023';
  end if;

  if not exists (
    select 1 from storage.objects
    where bucket_id = 'payment-proofs' and name = p_storage_path
  ) then
    raise exception 'Payment proof file was not uploaded'
      using errcode = '22023';
  end if;

  payment_amount := target_booking.quoted_amount;

  insert into public.booking_payments (booking_id, amount, payment_method, status)
  values (target_booking.id, payment_amount, p_payment_method, 'proof_submitted')
  on conflict (booking_id) do update
    set amount = excluded.amount,
        payment_method = excluded.payment_method,
        status = 'proof_submitted',
        provider_reference = null,
        reviewed_by = null,
        reviewed_at = null,
        updated_at = now()
    where public.booking_payments.status = 'rejected'
  returning id into payment_id;

  if payment_id is null then
    raise exception 'A payment proof is already awaiting review or has been verified'
      using errcode = '23505';
  end if;

  insert into public.booking_payment_proofs (payment_id, storage_path, content_type, file_size_bytes)
  values (payment_id, p_storage_path, p_content_type, p_file_size_bytes);

  update public.bookings
  set expires_at = null
  where id = target_booking.id;

  return payment_id;
end;
$$;

revoke all on function public.submit_booking_payment_proof(uuid, text, text, integer, text) from public;
grant execute on function public.submit_booking_payment_proof(uuid, text, text, integer, text) to anon, authenticated;

create or replace function public.audit_payment_review()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if old.status is distinct from new.status then
    insert into public.audit_logs (actor_id, actor_type, entity_type, entity_id, action, details)
    values (
      auth.uid(), case when auth.uid() is null then 'customer' else 'admin' end, 'payment', new.id::text,
      case new.status
        when 'verified' then 'payment_verified'
        when 'rejected' then 'payment_rejected'
        else 'payment_proof_resubmitted'
      end,
      jsonb_build_object('booking_id', new.booking_id, 'old_status', old.status, 'new_status', new.status)
    );
  end if;
  return new;
end;
$$;

drop trigger if exists booking_payments_audit_review on public.booking_payments;
create trigger booking_payments_audit_review
after update of status on public.booking_payments
for each row execute function public.audit_payment_review();

create or replace function public.set_payment_review_metadata()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if new.status is distinct from old.status then
    if new.status in ('verified', 'rejected') then
      new.reviewed_at := now();
      new.reviewed_by := auth.uid();
    else
      new.reviewed_at := null;
      new.reviewed_by := null;
    end if;
    new.updated_at := now();
  end if;
  return new;
end;
$$;

drop trigger if exists booking_payments_set_review_metadata on public.booking_payments;
create trigger booking_payments_set_review_metadata
before update of status on public.booking_payments
for each row execute function public.set_payment_review_metadata();

create or replace function public.validate_payment_status_transition()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if new.status is distinct from old.status
    and not (
      (old.status = 'proof_submitted' and new.status in ('verified', 'rejected'))
      or (old.status = 'rejected' and new.status = 'proof_submitted')
    ) then
    raise exception 'Invalid payment status transition'
      using errcode = '23514';
  end if;
  return new;
end;
$$;

drop trigger if exists booking_payments_validate_status on public.booking_payments;
create trigger booking_payments_validate_status
before update of status on public.booking_payments
for each row execute function public.validate_payment_status_transition();

create or replace function public.resolve_booking_after_payment_review()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.status = 'verified' and old.status is distinct from new.status then
    update public.bookings
    set status = 'approved'
    where id = new.booking_id and status = 'pending';
  elsif new.status = 'rejected' and old.status is distinct from new.status then
    update public.bookings
    set status = 'declined',
        cancellation_reason = 'admin'
    where id = new.booking_id and status = 'pending';
  end if;
  return new;
end;
$$;

drop trigger if exists booking_payments_approve_booking on public.booking_payments;
drop trigger if exists booking_payments_resolve_booking on public.booking_payments;
create trigger booking_payments_resolve_booking
after update of status on public.booking_payments
for each row execute function public.resolve_booking_after_payment_review();

create table if not exists public.email_outbox (
  id bigint generated always as identity primary key,
  booking_id uuid not null references public.bookings (id) on delete cascade,
  event_key text not null unique,
  recipient_email text not null,
  template_key text not null,
  payload jsonb not null default '{}'::jsonb,
  status text not null default 'queued' check (status in ('queued', 'sending', 'sent', 'failed')),
  attempt_count integer not null default 0 check (attempt_count >= 0),
  last_error text,
  created_at timestamptz not null default now(),
  sent_at timestamptz
);

create index if not exists email_outbox_queue_idx
  on public.email_outbox (created_at)
  where status in ('queued', 'failed');

alter table public.email_outbox enable row level security;
revoke all on public.email_outbox from anon, authenticated;
grant select on public.email_outbox to authenticated;

drop policy if exists "Admins can read email outbox" on public.email_outbox;
create policy "Admins can read email outbox"
  on public.email_outbox for select to authenticated
  using ((select public.is_admin()));

grant select, insert, update on public.email_outbox to service_role;
grant usage, select on sequence public.email_outbox_id_seq to service_role;

create or replace function public.queue_booking_confirmation_email()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  service_name text;
begin
  if new.status = 'approved' and old.status is distinct from new.status then
    select name into service_name
    from public.services where id = new.service_id;

    insert into public.email_outbox (
      booking_id, event_key, recipient_email, template_key, payload
    )
    values (
      new.id,
      new.id::text || ':approved:' || new.updated_at::text,
      new.customer_email,
      'booking_confirmation',
      jsonb_build_object(
        'customer_name', new.customer_name,
        'booking_date', new.booking_date,
        'start_time', new.start_time,
        'end_time', new.end_time,
        'court_number', new.court_number,
        'service_name', service_name,
        'amount', new.quoted_amount
      )
    )
    on conflict (event_key) do nothing;
  end if;
  return new;
end;
$$;

drop trigger if exists bookings_queue_confirmation_email on public.bookings;
create trigger bookings_queue_confirmation_email
after update of status on public.bookings
for each row execute function public.queue_booking_confirmation_email();

grant insert, update, delete on public.business_hours, public.blocked_dates to authenticated;

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    begin
      alter publication supabase_realtime add table public.court_settings;
    exception when duplicate_object then
      null;
    end;
  end if;
end
$$;


update storage.buckets
set public = false,
    file_size_limit = 5242880,
    allowed_mime_types = array['image/jpeg', 'image/png']
where id = 'payment-proofs';

alter table public.booking_payment_proofs
  drop constraint if exists booking_payment_proofs_content_type_check;

alter table public.booking_payment_proofs
  add constraint booking_payment_proofs_image_type_check
  check (content_type in ('image/jpeg', 'image/png')) not valid;

create or replace function public.submit_booking_payment_proof(
  p_access_token uuid,
  p_storage_path text,
  p_content_type text,
  p_file_size_bytes integer,
  p_payment_method text default 'qrph'
)
returns uuid
language plpgsql
security definer
set search_path = public, storage, pg_temp
as $$
declare
  target_booking public.bookings%rowtype;
  payment_id uuid;
  payment_amount numeric(10, 2);
begin
  if p_content_type not in ('image/jpeg', 'image/png')
    or p_file_size_bytes not between 1 and 5242880
    or p_payment_method not in ('qrph', 'cash', 'bank_transfer', 'other')
    or p_storage_path not like p_access_token::text || '/%' then
    raise exception 'Invalid payment proof metadata'
      using errcode = '22023';
  end if;

  select * into target_booking
  from public.bookings
  where customer_access_token = p_access_token
  for update;

  if not found or target_booking.status <> 'pending'
    or (target_booking.expires_at is not null and target_booking.expires_at <= now()) then
    raise exception 'Booking is not eligible for payment proof submission'
      using errcode = '22023';
  end if;

  if not exists (
    select 1 from storage.objects
    where bucket_id = 'payment-proofs' and name = p_storage_path
  ) then
    raise exception 'Payment proof file was not uploaded'
      using errcode = '22023';
  end if;

  payment_amount := target_booking.quoted_amount;

  insert into public.booking_payments (booking_id, amount, payment_method, status)
  values (target_booking.id, payment_amount, p_payment_method, 'proof_submitted')
  on conflict (booking_id) do update
    set amount = excluded.amount,
        payment_method = excluded.payment_method,
        status = 'proof_submitted',
        provider_reference = null,
        reviewed_by = null,
        reviewed_at = null,
        updated_at = now()
    where public.booking_payments.status = 'rejected'
  returning id into payment_id;

  if payment_id is null then
    select payment.id into payment_id
    from public.booking_payments as payment
    join public.booking_payment_proofs as proof on proof.payment_id = payment.id
    where payment.booking_id = target_booking.id
      and payment.status in ('proof_submitted', 'verified')
      and proof.storage_path = p_storage_path;

    if payment_id is null then
      raise exception 'A payment proof is already awaiting review or has been verified'
        using errcode = '23505';
    end if;

    return payment_id;
  end if;

  insert into public.booking_payment_proofs (payment_id, storage_path, content_type, file_size_bytes)
  values (payment_id, p_storage_path, p_content_type, p_file_size_bytes);

  update public.bookings
  set expires_at = null
  where id = target_booking.id;

  return payment_id;
end;
$$;

revoke all on function public.submit_booking_payment_proof(uuid, text, text, integer, text) from public;
grant execute on function public.submit_booking_payment_proof(uuid, text, text, integer, text) to anon, authenticated;


alter table public.profiles
  add column if not exists email text;

update public.profiles as profile
set email = auth_user.email
from auth.users as auth_user
where profile.id = auth_user.id
  and profile.email is distinct from auth_user.email;

create or replace function public.create_profile_for_new_user()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  insert into public.profiles (id, email)
  values (new.id, new.email)
  on conflict (id) do update
    set email = excluded.email;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
after insert on auth.users
for each row execute function public.create_profile_for_new_user();

drop trigger if exists on_auth_user_email_updated on auth.users;
create trigger on_auth_user_email_updated
after update of email on auth.users
for each row execute function public.create_profile_for_new_user();

-- Run after creating the account in Supabase Authentication > Users.
update public.profiles
set role = 'admin'
where lower(email) = lower('admin@pickleball.com');
