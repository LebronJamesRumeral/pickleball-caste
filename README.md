# RALLY 7 Castillejos Pickleball Court

A mobile-first court booking application for RALLY 7 in Castillejos, Zambales. The public booking page and staff dashboard use Supabase for persistence, authentication, and live availability.

## Local development

1. Create a Supabase project.
2. Copy `.env.example` to `.env.local` and set `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY` from the Supabase project API settings. The anon key is intended for browser use and is protected by the database's row-level security; never put the `service_role` key in this app.
3. Apply every SQL migration in `supabase/migrations/` in timestamp order in the Supabase SQL Editor, one file at a time. The completed status is added in its own migration before the lifecycle-lock migration. Alternatively, initialize/link the Supabase CLI (`supabase init`, `supabase link --project-ref <project-ref>`) and run `supabase db push`.
4. Create the admin user in Supabase Authentication > Users with the email `admin@pickleball.com` and a password you choose. Supabase Auth stores and verifies the password; application profiles store the user's email and role, never a plaintext password. Then run this in the SQL Editor to grant admin access:

   ```sql
   update public.profiles
   set role = 'admin'
   where lower(email) = lower('admin@pickleball.com');
   ```

   The profile and email are created/synchronized automatically when an Auth user is created or changes email. The migration does not create an Auth user or set a password; create the user through the Supabase dashboard first.

5. To deliver approval receipts, configure a verified sender in Resend, deploy `send-booking-confirmation` with `supabase functions deploy send-booking-confirmation`, then set the Edge Function secrets with `supabase secrets set RESEND_API_KEY=your-key RESEND_FROM_EMAIL="RALLY 7 <bookings@yourdomain.com>"`. Supabase supplies the function URL and service-role credential at runtime; neither belongs in the browser environment.
6. Start the app with `npm run dev`.

The migrations seed four services, daily 6:00 AM–12:00 MN business hours, and default add-on prices. Update them in the Supabase tables to match actual offerings. The database uses custom Realtime Broadcast events for public availability and customer status; keep Realtime enabled for the project. Admin booking changes also use Postgres Changes and the migration adds `bookings` to `supabase_realtime` when that publication exists.

The operations migrations expire unreviewed booking holds after 15 minutes using `pg_cron`. Independently, every session locks 15 minutes after its scheduled end: pending requests that were not approved expire, and approved bookings become completed. Locked and terminal bookings cannot be edited, including during the interval before the next cron run. A proof submission keeps its pending booking held until staff approves or declines it, but it does not extend the session lock. Proofs are private JPG/PNG files limited to 5 MB; only administrators can create a temporary signed URL to view them. Approval queues a receipt and invokes the `send-booking-confirmation` Edge Function, which sends through Resend. The schema also includes shared court settings and an admin-readable audit log.

## Routes and behavior

- `/` — club landing page and booking entry points.
- `/book` — service, date, court, and duration selection, followed by a demo QR, payment-proof image upload, and pending confirmation.
- `/booking-status/[token]` — private, unguessable status link that updates live when staff approve, decline, or cancel a request. Notifications are on-screen; no email provider or Edge Function is configured.
- `/admin-login` — Supabase email/password sign-in.
- `/admin` — authenticated admin booking list with status/date filters, CSV export, private proof-image review, and booking approval.
- `/admin/pricing` — authenticated editor for service rates and add-on prices shown on the public landing page.

The receipt sender requires a configured Resend API key and verified sender address. If email delivery fails, the booking remains approved and the failed message remains in the email outbox for retry.

## Security and booking rules

Row Level Security is enabled for application tables. Anonymous visitors can read public service, schedule, pricing, and court settings and create pending requests; booking records and audit/payment records are restricted to admins. Public availability and customer status use narrowly scoped RPCs and Broadcast payloads; neither exposes customer contact details. Database triggers validate dates, blocked dates, active services, court status, and business hours. An exclusion constraint prevents overlapping active bookings per court. Pricing and court settings use admin-only write policies.

The Supabase anon key is intended for browser use and is the only key used by this frontend. Never expose a Supabase service-role key.
