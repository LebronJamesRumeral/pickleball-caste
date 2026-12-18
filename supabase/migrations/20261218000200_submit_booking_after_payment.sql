do $$
declare
  exclusion_constraint record;
begin
  for exclusion_constraint in
    select conname
    from pg_constraint
    where conrelid = 'public.bookings'::regclass and contype = 'x'
  loop
    execute format('alter table public.bookings drop constraint %I', exclusion_constraint.conname);
  end loop;
end
$$;

alter table public.bookings
  add constraint bookings_active_reservations_excl
  exclude using gist (
    court_number with =,
    tsrange(booking_date + start_time, booking_date + end_time, '[)') with &&
  ) where (status in ('awaiting_payment', 'pending', 'approved'));

drop index if exists public.bookings_pending_email_slot_idx;
create unique index bookings_pending_email_slot_idx
  on public.bookings (booking_date, lower(customer_email), start_time)
  where (status in ('awaiting_payment', 'pending', 'approved'));

drop index if exists public.bookings_pending_phone_slot_idx;
create unique index bookings_pending_phone_slot_idx
  on public.bookings (booking_date, regexp_replace(customer_phone, '[^0-9]', '', 'g'), start_time)
  where (status in ('awaiting_payment', 'pending', 'approved'));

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
  select booking.booking_date, booking.start_time, booking.end_time, booking.status, booking.court_number
  from public.bookings as booking
  where booking.booking_date = p_date
    and booking.status in ('awaiting_payment', 'pending', 'approved')
  order by booking.start_time, booking.court_number;
$$;

grant execute on function public.get_public_availability(date) to anon, authenticated;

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
    customer_access_token,
    status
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
    coalesce(p_access_token, gen_random_uuid()),
    'awaiting_payment'
  );
end;
$$;

drop policy if exists "Public can create pending bookings" on public.bookings;
create policy "Public can create unpaid booking holds"
  on public.bookings for insert to anon, authenticated
  with check (
    status = 'awaiting_payment'
    and (
      auth.uid() is null
      or exists (
        select 1
        from public.profiles
        where id = auth.uid() and is_active and not must_change_password
      )
    )
  );

revoke insert on public.bookings from anon, authenticated;
revoke insert (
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
) on public.bookings from anon, authenticated;

revoke all on function public.create_booking(text, text, text, uuid, smallint, date, time, time, text, uuid) from public;
grant execute on function public.create_booking(text, text, text, uuid, smallint, date, time, time, text, uuid) to anon, authenticated;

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
    if new.status = 'awaiting_payment' then
      return new;
    end if;

    insert into public.audit_logs (actor_id, actor_type, entity_type, entity_id, action, details)
    values (
      auth.uid(), actor_kind, 'booking', new.id::text, 'booking_submitted',
      jsonb_build_object('booking_date', new.booking_date, 'start_time', new.start_time,
        'end_time', new.end_time, 'court_number', new.court_number, 'status', new.status)
    );
    return new;
  end if;

  if old.status = 'awaiting_payment' and new.status = 'pending' then
    audit_action := 'booking_submitted';
    actor_kind := 'customer';
  elsif old.status is distinct from new.status then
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
      and status in ('awaiting_payment', 'pending')
      and expires_at > now()
  );
$$;

grant execute on function public.can_upload_booking_proof(text) to anon, authenticated;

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

  if not found
    or target_booking.status not in ('awaiting_payment', 'pending')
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
  set status = 'pending',
      expires_at = null
  where id = target_booking.id;

  return payment_id;
end;
$$;

revoke all on function public.submit_booking_payment_proof(uuid, text, text, integer, text) from public;
grant execute on function public.submit_booking_payment_proof(uuid, text, text, integer, text) to anon, authenticated;

create or replace function public.validate_booking()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare
  hours public.business_hours%rowtype;
  booking_lock_time timestamptz;
  status_change_only_fields text[] := array['status', 'cancellation_reason', 'updated_at'];
  payment_submission_fields text[] := array['status', 'cancellation_reason', 'updated_at', 'expires_at'];
begin
  if tg_op = 'UPDATE' then
    if new.booking_date = old.booking_date
      and new.start_time = old.start_time
      and new.end_time = old.end_time
      and new.service_id = old.service_id
      and new.court_number = old.court_number
      and new.status in ('declined', 'cancelled', 'expired', 'completed') then
      return new;
    end if;

    booking_lock_time := (
      (old.booking_date + old.end_time) at time zone 'Asia/Manila'
    ) + interval '15 minutes';

    if old.status = 'awaiting_payment'
      and new.status = 'pending'
      and now() < booking_lock_time
      and (to_jsonb(new) - payment_submission_fields)
        is not distinct from (to_jsonb(old) - payment_submission_fields) then
      return new;
    end if;

    if old.status = 'pending'
      and new.status in ('approved', 'declined')
      and now() < booking_lock_time
      and (to_jsonb(new) - status_change_only_fields)
        is not distinct from (to_jsonb(old) - status_change_only_fields) then
      return new;
    end if;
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
  where status in ('awaiting_payment', 'pending')
    and expires_at <= now();

  get diagnostics expired_count = row_count;
  return expired_count;
end;
$$;

revoke all on function public.expire_pending_bookings() from public, anon, authenticated;

create or replace function public.close_past_bookings()
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  closed_count integer;
begin
  update public.bookings
  set status = case
        when status in ('awaiting_payment', 'pending') then 'expired'::public.booking_status
        else 'completed'::public.booking_status
      end,
      cancellation_reason = case
        when status in ('awaiting_payment', 'pending') then 'pending_timeout'
        else cancellation_reason
      end
  where status in ('awaiting_payment', 'pending', 'approved')
    and now() >= (
      (booking_date + end_time) at time zone 'Asia/Manila'
    ) + interval '15 minutes';

  get diagnostics closed_count = row_count;
  return closed_count;
end;
$$;

create or replace function public.prevent_locked_booking_changes()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare
  booking_lock_time timestamptz;
  booking_close_fields text[] := array['status', 'cancellation_reason', 'updated_at'];
  completion_fields text[] := array['status', 'updated_at'];
begin
  if old.status in ('declined', 'cancelled', 'expired', 'completed') then
    raise exception 'This booking is locked and can no longer be edited'
      using errcode = '23514';
  end if;

  booking_lock_time := (
    (old.booking_date + old.end_time) at time zone 'Asia/Manila'
  ) + interval '15 minutes';

  if new.status = 'completed'
    and (old.status <> 'approved' or now() < booking_lock_time) then
    raise exception 'A booking cannot be completed before its lock time'
      using errcode = '23514';
  end if;

  if now() >= booking_lock_time then
    if old.status in ('awaiting_payment', 'pending')
      and new.status = 'expired'
      and new.cancellation_reason = 'pending_timeout'
      and (to_jsonb(new) - booking_close_fields)
        is not distinct from (to_jsonb(old) - booking_close_fields) then
      return new;
    end if;

    if old.status = 'approved'
      and new.status = 'completed'
      and (to_jsonb(new) - completion_fields)
        is not distinct from (to_jsonb(old) - completion_fields) then
      return new;
    end if;

    raise exception 'This booking is locked and can no longer be edited'
      using errcode = '23514';
  end if;

  return new;
end;
$$;
