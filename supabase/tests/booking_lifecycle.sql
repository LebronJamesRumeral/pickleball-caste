-- Run as the Supabase project owner against a migrated test database.
-- All fixture rows, audit entries, and Realtime messages are rolled back.
begin;

create temp table lifecycle_test_bookings (
  test_name text primary key,
  booking_id uuid not null
) on commit drop;

do $$
declare
  local_now timestamp without time zone := now() at time zone 'Asia/Manila';
  local_end timestamp without time zone;
  local_start timestamp without time zone;
  future_date date;
  service_key uuid;
  fixture record;
  booking_key uuid;
  closed_rows integer;
  second_close_rows integer;
  test_row public.bookings%rowtype;
  test_payment_id uuid;
  transition_status text;
  expected_topic text;
begin
  if local_now::time < time '01:15' or local_now::time > time '22:45' then
    raise exception 'Run this test between 01:15 and 22:45 Asia/Manila time';
  end if;

  select id into service_key
  from public.services
  where is_active
  order by id
  limit 1;
  if service_key is null then
    raise exception 'The test requires at least one active service';
  end if;

  for fixture in
    select * from (values
      ('pending-close', 1::smallint),
      ('approved-close', 2::smallint),
      ('recently-ended', 3::smallint),
      ('locked-before-cron', 4::smallint),
      ('started-session', 5::smallint),
      ('approval-after-lock', 6::smallint),
      ('unpaid-hold', 1::smallint),
      ('awaiting-payment-hold', 6::smallint),
      ('midnight-session', 7::smallint),
      ('declined-terminal', 2::smallint),
      ('cancelled-terminal', 3::smallint)
    ) as fixtures(test_name, court_number)
  loop
    future_date := local_now::date + 30 + (select count(*)::integer from lifecycle_test_bookings);
    insert into public.bookings (
      customer_name, customer_email, customer_phone, service_id, court_number,
      booking_date, start_time, end_time, notes, status
    )
    values (
      'Lifecycle Test', fixture.test_name || '@example.test',
      '09' || lpad((100000000 + (select count(*) from lifecycle_test_bookings))::text, 9, '0'),
      service_key, fixture.court_number, future_date, time '07:00', time '08:00', '',
      case when fixture.test_name = 'awaiting-payment-hold'
        then 'awaiting_payment'::public.booking_status
        else 'pending'::public.booking_status
      end
    )
    returning id into booking_key;

    insert into lifecycle_test_bookings (test_name, booking_id)
    values (fixture.test_name, booking_key);
  end loop;

  if exists (
    select 1 from public.audit_logs
    where entity_type = 'booking'
      and entity_id = (select booking_id::text from lifecycle_test_bookings where test_name = 'awaiting-payment-hold')
      and action = 'booking_submitted'
  ) then
    raise exception 'An unpaid booking hold must not be audited as a submitted request';
  end if;

  update public.bookings
  set status = 'approved'
  where id in (
    select booking_id from lifecycle_test_bookings
    where test_name in ('approved-close', 'midnight-session')
  );
  update public.bookings
  set status = 'declined'
  where id = (select booking_id from lifecycle_test_bookings where test_name = 'declined-terminal');
  update public.bookings
  set status = 'cancelled'
  where id = (select booking_id from lifecycle_test_bookings where test_name = 'cancelled-terminal');
  delete from public.email_outbox
  where booking_id in (
    select booking_id from lifecycle_test_bookings
    where test_name in ('approved-close', 'midnight-session')
  );

  insert into public.booking_payments (booking_id, amount, payment_method, status)
  values (
    (select booking_id from lifecycle_test_bookings where test_name = 'pending-close'),
    500, 'qrph', 'proof_submitted'
  )
  returning id into test_payment_id;
  insert into public.booking_payment_proofs (payment_id, storage_path, content_type, file_size_bytes)
  values (test_payment_id, 'lifecycle-test/' || test_payment_id::text || '.jpg', 'image/jpeg', 1024);

  alter table public.bookings disable trigger zz_bookings_validate;

  local_end := local_now - interval '20 minutes';
  local_start := local_end - interval '5 minutes';
  update public.bookings
  set booking_date = local_end::date, start_time = local_start::time, end_time = local_end::time
  where id in (
    select booking_id from lifecycle_test_bookings
    where test_name in ('pending-close', 'approved-close', 'locked-before-cron', 'approval-after-lock')
  );

  local_end := local_now - interval '10 minutes';
  local_start := local_end - interval '5 minutes';
  update public.bookings
  set booking_date = local_end::date, start_time = local_start::time, end_time = local_end::time
  where id = (select booking_id from lifecycle_test_bookings where test_name = 'recently-ended');

  local_start := local_now - interval '5 minutes';
  local_end := local_now + interval '10 minutes';
  update public.bookings
  set booking_date = local_now::date, start_time = local_start::time, end_time = local_end::time
  where id = (select booking_id from lifecycle_test_bookings where test_name = 'started-session');

  update public.bookings
  set booking_date = local_now::date - 2, start_time = time '23:00', end_time = time '24:00'
  where id = (select booking_id from lifecycle_test_bookings where test_name = 'midnight-session');

  if not exists (
    select 1
    from public.get_public_availability((
      select booking_date from public.bookings
      where id = (select booking_id from lifecycle_test_bookings where test_name = 'awaiting-payment-hold')
    )) as availability
    where availability.status = 'awaiting_payment'
      and availability.court_number = (
        select court_number from public.bookings
        where id = (select booking_id from lifecycle_test_bookings where test_name = 'awaiting-payment-hold')
      )
  ) then
    raise exception 'An awaiting-payment booking must reserve its court while the hold is active';
  end if;

  update public.bookings
  set expires_at = now() - interval '1 minute'
  where id in (
    select booking_id from lifecycle_test_bookings
    where test_name in ('unpaid-hold', 'awaiting-payment-hold')
  );

  alter table public.bookings enable trigger zz_bookings_validate;

  select * into test_row
  from public.bookings
  where id = (select booking_id from lifecycle_test_bookings where test_name = 'recently-ended');
  if test_row.status <> 'pending'
    or now() >= ((test_row.booking_date + test_row.end_time) at time zone 'Asia/Manila') + interval '15 minutes' then
    raise exception 'A session ended 10 minutes ago must remain pending until its lock time';
  end if;

  begin
    update public.bookings
    set notes = 'must be rejected before cron'
    where id = (select booking_id from lifecycle_test_bookings where test_name = 'locked-before-cron');
    raise exception 'Expected the locked booking edit to fail';
  exception when check_violation then
    if sqlerrm <> 'This booking is locked and can no longer be edited' then
      raise;
    end if;
  end;

  begin
    update public.bookings
    set status = 'approved'
    where id = (select booking_id from lifecycle_test_bookings where test_name = 'approval-after-lock');
    raise exception 'Expected approval after lock time to fail';
  exception when check_violation then
    if sqlerrm <> 'This booking is locked and can no longer be edited' then
      raise;
    end if;
  end;

  update public.bookings
  set status = 'approved'
  where id = (select booking_id from lifecycle_test_bookings where test_name = 'started-session');
  if (select status from public.bookings where id = (
    select booking_id from lifecycle_test_bookings where test_name = 'started-session'
  )) <> 'approved' then
    raise exception 'A pending booking whose session has started must still be approvable before lock time';
  end if;

  perform public.expire_pending_bookings();
  if (select status from public.bookings where id = (
    select booking_id from lifecycle_test_bookings where test_name = 'unpaid-hold'
  )) <> 'expired' then
    raise exception 'The existing 15-minute unpaid hold expiry stopped working';
  end if;
  if (select status from public.bookings where id = (
    select booking_id from lifecycle_test_bookings where test_name = 'awaiting-payment-hold'
  )) <> 'expired' then
    raise exception 'An awaiting-payment booking must expire when its payment window ends';
  end if;

  closed_rows := public.close_past_bookings();
  if (select status from public.bookings where id = (
    select booking_id from lifecycle_test_bookings where test_name = 'pending-close'
  )) <> 'expired'
    or (select cancellation_reason from public.bookings where id = (
      select booking_id from lifecycle_test_bookings where test_name = 'pending-close'
    )) <> 'pending_timeout' then
    raise exception 'An old pending booking was not expired with pending_timeout';
  end if;
  if (select status from public.bookings where id = (
    select booking_id from lifecycle_test_bookings where test_name = 'approved-close'
  )) <> 'completed' then
    raise exception 'An old approved booking was not completed';
  end if;
  if (select status from public.bookings where id = (
    select booking_id from lifecycle_test_bookings where test_name = 'recently-ended'
  )) <> 'pending' then
    raise exception 'A booking before lock time was closed by the lifecycle function';
  end if;
  if (select status from public.booking_payments where id = test_payment_id) <> 'proof_submitted' then
    raise exception 'Closing a booking must not alter its submitted payment row';
  end if;
  if closed_rows < 3 then
    raise exception 'The close function did not report all eligible fixture rows';
  end if;

  second_close_rows := public.close_past_bookings();
  if second_close_rows <> 0 then
    raise exception 'close_past_bookings must be idempotent';
  end if;

  begin
    update public.bookings set notes = 'terminal edit' where id = (
      select booking_id from lifecycle_test_bookings where test_name = 'pending-close'
    );
    raise exception 'Expected an expired booking update to fail';
  exception when check_violation then null;
  end;
  begin
    update public.bookings set notes = 'terminal edit' where id = (
      select booking_id from lifecycle_test_bookings where test_name = 'approved-close'
    );
    raise exception 'Expected a completed booking update to fail';
  exception when check_violation then null;
  end;
  begin
    update public.bookings set notes = 'terminal edit' where id = (
      select booking_id from lifecycle_test_bookings where test_name = 'declined-terminal'
    );
    raise exception 'Expected a declined booking update to fail';
  exception when check_violation then null;
  end;
  begin
    update public.bookings set notes = 'terminal edit' where id = (
      select booking_id from lifecycle_test_bookings where test_name = 'cancelled-terminal'
    );
    raise exception 'Expected a cancelled booking update to fail';
  exception when check_violation then null;
  end;

  foreach transition_status in array array['verified', 'rejected']
  loop
    begin
      update public.booking_payments
      set status = transition_status
      where id = test_payment_id;
      raise exception 'Expected a payment review on an expired booking to fail';
    exception when check_violation then
      if sqlerrm <> 'Booking is no longer eligible for payment review' then
        raise;
      end if;
    end;
  end loop;

  if exists (
    select 1 from public.get_public_availability(
      (select booking_date from public.bookings where id = (
        select booking_id from lifecycle_test_bookings where test_name = 'pending-close'
      ))
    ) as availability
    where availability.court_number = (
      select court_number from public.bookings where id = (
        select booking_id from lifecycle_test_bookings where test_name = 'pending-close'
      )
    )
      and availability.start_time = (
        select start_time from public.bookings where id = (
          select booking_id from lifecycle_test_bookings where test_name = 'pending-close'
        )
      )
  ) then
    raise exception 'Expired bookings must be excluded from public availability';
  end if;
  if exists (
    select 1 from public.get_public_availability(
      (select booking_date from public.bookings where id = (
        select booking_id from lifecycle_test_bookings where test_name = 'approved-close'
      ))
    ) as availability
    where availability.court_number = (
      select court_number from public.bookings where id = (
        select booking_id from lifecycle_test_bookings where test_name = 'approved-close'
      )
    )
      and availability.start_time = (
        select start_time from public.bookings where id = (
          select booking_id from lifecycle_test_bookings where test_name = 'approved-close'
        )
      )
  ) then
    raise exception 'Completed bookings must be excluded from public availability';
  end if;

  expected_topic := 'availability:' || (
    select booking_date::text from public.bookings where id = (
      select booking_id from lifecycle_test_bookings where test_name = 'pending-close'
    )
  );
  if not exists (
    select 1
    from realtime.messages
    where topic = expected_topic
      and event = 'availability_changed'
      and payload->>'status' = 'expired'
  ) then
    raise exception 'Closing a booking must broadcast availability_changed for the date';
  end if;
  if not exists (
    select 1
    from public.audit_logs
    where entity_type = 'booking'
      and entity_id = (select booking_id::text from lifecycle_test_bookings where test_name = 'pending-close')
      and actor_type = 'system'
      and details->>'new_status' = 'expired'
  ) then
    raise exception 'Closing a booking must write a system audit log with its new status';
  end if;
  if not exists (
    select 1
    from public.audit_logs
    where entity_type = 'booking'
      and entity_id = (select booking_id::text from lifecycle_test_bookings where test_name = 'approved-close')
      and actor_type = 'system'
      and details->>'new_status' = 'completed'
  ) then
    raise exception 'Completing a booking must write a system audit log with its new status';
  end if;
  if exists (
    select 1 from public.email_outbox
    where booking_id in (
      select booking_id from lifecycle_test_bookings
      where test_name in ('pending-close', 'approved-close', 'midnight-session')
    )
  ) then
    raise exception 'Expiry or completion must not queue a confirmation email';
  end if;

  if date '2026-01-01' + time '24:00' <> timestamp '2026-01-02 00:00:00' then
    raise exception 'PostgreSQL date + time 24:00 did not resolve to next-day midnight';
  end if;
  if (
    ((date '2026-01-01' + time '24:00') at time zone 'Asia/Manila') + interval '15 minutes'
  ) <> (
    (timestamp '2026-01-02 00:15:00' at time zone 'Asia/Manila')
  ) then
    raise exception 'A 24:00 booking must lock at 00:15 the following day';
  end if;
  if (select status from public.bookings where id = (
    select booking_id from lifecycle_test_bookings where test_name = 'midnight-session'
  )) <> 'completed' then
    raise exception 'The midnight-ending session was not completed after its lock time';
  end if;
end;
$$;

rollback;
