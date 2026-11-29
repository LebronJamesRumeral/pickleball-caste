# RALLY 7 Castillejos Pickleball Court

A mobile-first court booking application for RALLY 7 in Castillejos, Zambales. The public booking page and staff dashboard use Supabase for persistence, authentication, and live availability.

## Local development

1. Create a Supabase project.
2. Copy `.env.example` to `.env.local` and set `SUPABASE_URL` and `SUPABASE_ANON_KEY` from the Supabase project API settings. The Next.js config exposes only these URL/anon-key values to browser code; never put the `service_role` key in this app.
3. Run `supabase/migrations/20261126000100_booking_backend.sql` in the Supabase SQL Editor, or initialize/link the Supabase CLI (`supabase init`, `supabase link --project-ref <project-ref>`) and run `supabase db push`.
4. Run `supabase/migrations/20261126000200_pricing_management.sql` after the booking migration to enable editable public rates.
5. Create an admin user in Supabase Authentication (email/password). Then promote its profile in the SQL Editor:

   ```sql
   update public.profiles
   set role = 'admin'
   where id = (select id from auth.users where email = 'admin@example.com');
   ```

6. Start the app with `npm run dev`.

The migration seeds four services and daily 6:00 AM–12:00 MN business hours. Update them in the Supabase tables to match actual offerings. The database uses custom Realtime Broadcast events for public availability and customer status; keep Realtime enabled for the project. Admin booking changes also use Postgres Changes and the migration adds `bookings` to `supabase_realtime` when that publication exists.

## Routes and behavior

- `/` — club landing page and booking entry points.
- `/book` — service, date, court, and duration selection; pending requests are temporarily blocked and displayed separately from approved bookings.
- `/booking-status/[token]` — private, unguessable status link that updates live when staff approve, decline, or cancel a request. Notifications are on-screen; no email provider or Edge Function is configured.
- `/admin-login` — Supabase email/password sign-in.
- `/admin` — authenticated admin booking list with status/date filters, CSV export, and confirmed approve, decline, and reschedule actions.
- `/admin/pricing` — authenticated editor for service rates and add-on prices shown on the public landing page.

## Security and booking rules

Row Level Security is enabled for every application table. Anonymous visitors can read service, schedule, and pricing data and create pending requests, while booking records are readable or mutable only by authenticated admins. Public availability and customer status use narrowly scoped RPCs and Broadcast payloads; neither exposes customer contact details. Database triggers reject past dates/times, blocked dates, inactive services, and bookings outside business hours. An exclusion constraint prevents overlapping active bookings per court, with additional unique indexes preventing duplicate requests from the same email or phone for the same slot. Pricing changes are protected by admin-only write policies and are sent to open landing pages via Supabase Realtime.

The Supabase anon key is intended for browser use and is the only key used by this frontend. Never expose a Supabase service-role key.
