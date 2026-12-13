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
        when status = 'pending' then 'expired'::public.booking_status
        else 'completed'::public.booking_status
      end,
      cancellation_reason = case
        when status = 'pending' then 'pending_timeout'
        else cancellation_reason
      end
  where status in ('pending', 'approved')
    and now() >= (
      (booking_date + end_time) at time zone 'Asia/Manila'
    ) + interval '15 minutes';

  get diagnostics closed_count = row_count;
  return closed_count;
end;
$$;

revoke all on function public.close_past_bookings() from public, anon, authenticated;

do $$
declare
  existing_job_id bigint;
begin
  select jobid into existing_job_id
  from cron.job
  where jobname = 'close-past-bookings';

  if existing_job_id is not null then
    perform cron.unschedule(existing_job_id);
  end if;

  perform cron.schedule(
    'close-past-bookings',
    '* * * * *',
    'select public.close_past_bookings();'
  );
end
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
    if old.status = 'pending'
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

create trigger prevent_locked_booking_changes
before update on public.bookings
for each row execute function public.prevent_locked_booking_changes();

drop trigger if exists bookings_validate on public.bookings;
create trigger zz_bookings_validate
before insert or update of service_id, court_number, booking_date, start_time, end_time, status
on public.bookings
for each row execute function public.validate_booking();

create or replace function public.validate_booking()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare
  hours public.business_hours%rowtype;
  booking_lock_time timestamptz;
  status_change_only_fields text[] := array['status', 'cancellation_reason', 'updated_at'];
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

create or replace function public.validate_payment_status_transition()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare
  target_booking public.bookings%rowtype;
begin
  if new.status is distinct from old.status
    and not (
      (old.status = 'proof_submitted' and new.status in ('verified', 'rejected'))
      or (old.status = 'rejected' and new.status = 'proof_submitted')
    ) then
    raise exception 'Invalid payment status transition'
      using errcode = '23514';
  end if;

  if old.status = 'proof_submitted'
    and new.status in ('verified', 'rejected') then
    select * into target_booking
    from public.bookings
    where id = new.booking_id
    for update;

    if not found
      or target_booking.status <> 'pending'
      or now() >= (
        (target_booking.booking_date + target_booking.end_time)
        at time zone 'Asia/Manila'
      ) + interval '15 minutes' then
      raise exception 'Booking is no longer eligible for payment review'
        using errcode = '23514';
    end if;
  end if;

  return new;
end;
$$;

select public.close_past_bookings();
