# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: booking-flows.spec.ts >> Guest and admin booking flows >> guest can book, submit proof, and open status
- Location: e2e\booking-flows.spec.ts:5:3

# Error details

```
Error: expect(locator).toBeVisible() failed

Locator: getByRole('heading', { name: /Complete your payment/i })
Expected: visible
Timeout: 30000ms
Error: element(s) not found

Call log:
  - Expect "toBeVisible" getByRole('heading', { name: /Complete your payment/i }) with timeout 30000ms
  - waiting for getByRole('heading', { name: /Complete your payment/i })

```

```yaml
- main:
  - link "RALLY 7 Castillejos home":
    - /url: /
    - strong: RALLY 7
    - text: Castillejos, Zambales · Pickleball Court
  - text: Court reservation Castillejos, Zambales · Open 6 AM–12 MN
  - link "Back to RALLY 7":
    - /url: /
  - text: YOUR NEXT GAME STARTS HERE
  - heading "Book your court." [level=1]:
    - text: Book your
    - emphasis: court.
  - paragraph: Pick your play, choose a time, and we'll see you out there.
  - navigation "Booking steps":
    - button "Service"
    - button "Date & court"
    - button "3 Your details" [disabled]
    - button "4 Payment" [disabled]
  - text: 03 / YOUR DETAILS
  - heading "Who's on the booking?" [level=2]
  - paragraph: We'll use these details for your court request.
  - text: Full name
  - textbox "Full name" [required]:
    - /placeholder: e.g. Mia Santos
    - text: E2E Guest 1797092914071
  - text: Email address
  - textbox "Email address" [required]:
    - /placeholder: you@example.com
    - text: e2e-1797092914071@example.test
  - text: Mobile number
  - textbox "Mobile number Enter a valid Philippine mobile number." [invalid] [required]:
    - /placeholder: 09XX XXX XXXX
    - text: "091092914071"
  - alert: Enter a valid Philippine mobile number.
  - text: Anything we should know? (optional)
  - textbox "Anything we should know? (optional)":
    - /placeholder: Add a note for the court team
  - text: BOOKING REVIEW
  - strong: ₱500
  - text: COURT
  - strong: Any available (currently Court 1)
  - text: Service
  - strong: Club / Tenant / Hotel Guest
  - text: Date
  - strong: Sunday, December 13, 2026
  - text: Play time
  - strong: 6:00 AM – 7:00 AM
  - text: Duration
  - strong: 1 hour
  - button "Back"
  - button "Continue to payment"
  - complementary:
    - heading "Your court summary" [level=3]
    - text: Club / Tenant / Hotel Guest
    - strong: ₱500
    - text: 1 hour
    - strong: ₱500/hr
    - text: Court assignment
    - strong: Court 1
    - text: Total
    - strong: ₱500
    - text: Request is confirmed after staff approval
  - link "RALLY 7 Castillejos home":
    - /url: /
    - strong: RALLY 7
    - text: Castillejos, Zambales · Pickleball Court
  - text: Castillejos, Zambales · Open daily 6 AM–12 MN
- alert
```

# Test source

```ts
  1  | import { expect, type Page } from '@playwright/test'
  2  | 
  3  | export const proofImage = {
  4  |   name: 'payment-proof.png',
  5  |   mimeType: 'image/png',
  6  |   buffer: Buffer.from(
  7  |     'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M/wHwAF/gJ/byxEAAAAAElFTkSuQmCC',
  8  |     'base64',
  9  |   ),
  10 | }
  11 | 
  12 | export function requireAdminCredentials() {
  13 |   const email = process.env.E2E_ADMIN_EMAIL
  14 |   const password = process.env.E2E_ADMIN_PASSWORD
  15 |   if (!email || !password) {
  16 |     throw new Error(
  17 |       'Missing E2E_ADMIN_EMAIL or E2E_ADMIN_PASSWORD. Add them to .env.local or the test process environment.',
  18 |     )
  19 |   }
  20 |   return { email, password }
  21 | }
  22 | 
  23 | export async function loginAdmin(page: Page) {
  24 |   const { email, password } = requireAdminCredentials()
  25 |   await page.goto('/admin-login')
  26 |   await page.getByLabel('Email').fill(email)
  27 |   await page.getByLabel('Password').fill(password)
  28 |   await page.getByRole('button', { name: 'Login' }).click()
  29 |   await expect(page).toHaveURL(/\/admin/)
  30 |   await expect(page.getByRole('heading', { name: /Manage bookings/i })).toBeVisible()
  31 | }
  32 | 
  33 | export function requireUserCredentials() {
  34 |   const email = process.env.E2E_USER_EMAIL
  35 |   const password = process.env.E2E_USER_PASSWORD
  36 |   if (!email || !password) {
  37 |     throw new Error(
  38 |       'Missing E2E_USER_EMAIL or E2E_USER_PASSWORD. Add a known non-admin account to .env.local or the test process environment.',
  39 |     )
  40 |   }
  41 |   return { email, password }
  42 | }
  43 | 
  44 | export async function createGuestBooking(page: Page, name: string, email: string, phone: string) {
  45 |   await page.goto('/book')
  46 |   await expect(page.getByRole('heading', { name: /Who's playing/i })).toBeVisible()
  47 |   await page.locator('.type-card').first().click()
  48 |   await page.getByRole('button', { name: /Choose a date/i }).click()
  49 | 
  50 |   const enabledDate = page.locator('.calendar-grid button:not([disabled])').first()
  51 |   await expect(enabledDate).toBeVisible()
  52 |   await enabledDate.click()
  53 | 
  54 |   const enabledSlot = page.locator('.slots-grid button:not([disabled])').first()
  55 |   await expect(enabledSlot).toBeVisible()
  56 |   await enabledSlot.click()
  57 |   await page.getByRole('button', { name: 'Your details', exact: true }).click()
  58 | 
  59 |   await page.locator('#booking-customer-name').fill(name)
  60 |   await page.locator('#booking-customer-email').fill(email)
  61 |   await page.locator('#booking-customer-phone').fill(phone)
  62 |   await page.getByRole('button', { name: /Continue to payment/i }).click()
> 63 |   await expect(page.getByRole('heading', { name: /Complete your payment/i })).toBeVisible()
     |                                                                               ^ Error: expect(locator).toBeVisible() failed
  64 | 
  65 |   await page.locator('input[type="file"]').setInputFiles(proofImage)
  66 |   await page.getByRole('button', { name: /Submit payment proof/i }).click()
  67 |   await expect(page.getByRole('heading', { name: /Proof submitted/i })).toBeVisible()
  68 | 
  69 |   const statusLink = page.getByRole('link', { name: /View booking status/i })
  70 |   await expect(statusLink).toBeVisible()
  71 |   const href = await statusLink.getAttribute('href')
  72 |   if (!href) throw new Error('Booking status link was not rendered.')
  73 |   return href
  74 | }
  75 | 
```