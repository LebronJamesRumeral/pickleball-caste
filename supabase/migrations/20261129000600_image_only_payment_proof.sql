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
