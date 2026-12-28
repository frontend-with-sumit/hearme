# 0004. Core booking thread

**Date**: 2026-11-22
**Status**: In Progress

## Summary

This designs the thinnest real booking that runs through every layer of HearMe: a visitor picks one seeded slot, enters a name and email, pays in Razorpay test mode, and the booking becomes confirmed only when a verified webhook says so. After that a Google Calendar event with a Meet link and a plain confirmation email follow. It is the walking skeleton (the first working line through the whole system) that every later slice thickens, so nothing in it is faked, but the slot rules, form, consent wording and screens are deliberately minimal. It needs no database migration, because specs 0001 and 0002 already settled the schema, the adapters and the no double booking constraint.

## Requirements

**User stories**:
- As a visitor, I want to pick a time, give my name and email, and pay, so that I get a confirmed private session with a join link.
- As the listener, I want a slot to be impossible to book twice and a booking to be confirmed only after real payment, so that I never owe someone a session they did not pay for or double book myself.
- As the engineer, I want one real booking running on a deployed preview, so that every later feature thickens a proven pipe instead of guessing at provider behaviour.

**Acceptance criteria** (the contract, each criterion is IDed and independently checkable):
- **AC-1**: `/book` lists seeded slots from a pure generator: the next 5 days starting tomorrow in IST, at 10:00 and 15:00 IST, each as long as the first bookable `SessionType`. A visitor can choose one, enter a preferred name (1 to 80 characters) and an email (valid, at most 254 characters), and submit. The server revalidates that the submitted start time is one of the generated slots.
- **AC-2**: Submitting creates a `HELD` booking through `createBookingHold` with `holdExpiresAt` = now + `AvailabilitySettings.holdLengthMinutes`. In the same transaction, before the insert, every `HELD` booking with an elapsed `holdExpiresAt` whose `blockedRange` overlaps the new one is set to `EXPIRED`. A second attempt at a slot that is held (unexpired) or confirmed is rejected by the database exclusion constraint and the visitor sees "slot taken", with no extra row written. Under concurrent attempts a free slot is never wrongly reported taken more than rarely; this is tested (see test scenarios).
- **AC-3**: `clientName` and `clientEmail` are stored as encrypted envelopes bound to the booking id and field name, and `emailLookupHmac` is set, all in the same single insert as the hold (the caller generates the booking id first, since the encryption only needs the id). A booking therefore never exists without its contact details. No name or email appears in plaintext in the database, logs, Razorpay order notes, Inngest event payloads, or stored `WebhookEvent` payloads.
- **AC-4**: In the same server action, a Razorpay Order is created through the `PaymentProvider` adapter with amount `Booking.priceInPaise`, currency `INR`, receipt `<bookingId>`, and a `Payment` row (`CREATED`, `idempotencyKey` `order-<bookingId>`) is written. Razorpay does not accept an idempotency key on Orders, so duplicates are prevented by HearMe's own unique columns, and the worst case is an unpaid orphan Order. If order creation fails, the booking is set to `CANCELLED` with `cancelledBy` `SYSTEM` and `cancelledAt` set, so the slot is freed at once, and the visitor sees a retryable error.
- **AC-5**: The visitor pays through Razorpay Standard Checkout (the browser modal) opened with the server created Order and a checkout `timeout` equal to the seconds left on the hold, so the modal cannot outlive the hold. The browser success callback only navigates to `/booking/<joinToken>?paid=1`; it never confirms a booking.
- **AC-6**: `POST /api/webhooks/razorpay` verifies `X-Razorpay-Signature` (HMAC SHA256 of the raw request body, compared in constant time) before reading or writing anything. A missing or invalid signature returns 400 and writes nothing.
- **AC-7**: Each delivery is deduplicated on `(RAZORPAY, x-razorpay-event-id)` in `WebhookEvent` with a redacted payload. A redelivery of a row whose `processedAt` is set returns 200 and does nothing. A redelivery of a row whose `processedAt` is still null re runs the steps (all idempotent), so a crash between commit and event send cannot lose the follow up work.
- **AC-8**: A verified `payment.captured` or `order.paid` (whichever arrives first; the other is a no op) for a `HELD` booking, with amount and currency matching the `Payment` row, runs one transaction that first locks the `Payment` row (`SELECT ... FOR UPDATE`, so concurrent deliveries queue): `Payment` becomes `CAPTURED` with `razorpayPaymentId`, `Booking` becomes `CONFIRMED` and `holdExpiresAt` is cleared. Delivering it twice, even at the same moment, changes nothing the second time.
- **AC-9**: Branching is decided by payment identity first, then status. Under the `Payment` row lock: (a) if `Payment.razorpayPaymentId` already equals the incoming payment id, this is a re run, so only the Inngest event is resent and no refund happens, whatever the booking status. (b) If the booking is `EXPIRED` or `CANCELLED`, or is `CONFIRMED` by a different payment id (a second capture on the same Order), the booking is never changed. The `Payment` is recorded `CAPTURED` first when it has no payment id yet. A `Refund` row (`PENDING`, reason `AUTO_EXPIRED_SLOT`, idempotency key `refund-<razorpayPaymentId>`, one refund per captured payment so a third capture is refunded too, with the same id in its notes) is inserted before the adapter call. On a re run the adapter first lists the payment's existing refunds and does not refund again if one matches. The result is recorded `PROCESSED` or `FAILED` and an `AuditLog` row is written (`REFUND_ISSUED`, actor `SYSTEM`). `processedAt` is set only after the refund call returns or a terminal failure is recorded; a retryable failure leaves it null so redelivery retries. A captured amount or currency that does not match the `Payment` row never confirms the booking, is logged without personal data, and is acknowledged.
- **AC-10**: After the confirming transaction commits, the webhook handler sends the Inngest event `booking/confirmed` with event id `booking-confirmed-<bookingId>` and a payload of the booking id only. The handler then sets `processedAt`. An Inngest function creates the calendar event through the `CalendarProvider` adapter on the dedicated sessions calendar: event id derived from the booking id, a Meet link requested, no attendees, title `HearMe session with <preferred name>`. The insert uses `conferenceDataVersion=1`. A Meet request that comes back `pending` with no link yet counts as a retryable error. A 409 on the derived event id fetches the existing event, and a fetched event with status `cancelled` is a terminal error, never `SYNCED`. On success it stores `calendarEventId`, `meetLink` and `calendarSyncStatus` `SYNCED`.
- **AC-11**: A calendar failure never un confirms a paid booking. Retryable errors are retried by Inngest, capped at 3 retries. The last attempt (or exhausted retries) is treated as terminal. A terminal error sets `calendarSyncStatus` `FAILED` and `calendarSyncError`, leaves the booking `CONFIRMED`, is returned as a value from the calendar step (not thrown, so it does not stop the function), and the confirmation email step still runs, without a Meet link.
- **AC-12**: The same function then sends the confirmation email through the `EmailProvider` adapter (Resend). The `EmailLog` row is upserted once as `QUEUED` with key `CONFIRMATION:<bookingId>:<rescheduleCount>`. On any retry the step skips if the row is `SENT`, otherwise it sends again with that same key as the Resend idempotency key, then sets `SENT`, `sentAt` and `providerMessageId`. The email body is rendered only from stored columns (never a live calendar read), so a retry sends an identical payload, which Resend's idempotency requires. The email is a plain string template. It shows the time in IST and in `Booking.timeZone`, the Meet link when present, and the status page link, and never includes a note. It is sent from the Resend test sender to the decrypted client email.
- **AC-13**: `/booking/<joinToken>` shows the booking state without showing the name or email: waiting for payment (with a "Complete payment" button that reopens checkout on the same Order only while `holdExpiresAt` is in the future), processing (shown when `?paid=1` is present and the booking is still `HELD`), confirmed (date and time in IST and in `Booking.timeZone`, Meet link once synced), or not booked (`EXPIRED` or `CANCELLED`). A `HELD` booking past `holdExpiresAt` with no `?paid=1` shows "This hold has ended" without the pay button. While the state is not final it refreshes every 2 seconds for up to 2 minutes, then says an email will follow. An unknown token returns 404. The route is dynamic and runs on the Node runtime.
- **AC-14**: `pnpm google:connect` runs the Google OAuth consent once on the engineer's machine with the single scope `calendar.events` and writes the encrypted refresh token, scopes and the dedicated calendar id (entered by hand at the prompt) into the `GoogleConnection` singleton. The OAuth consent screen is set to "In production" (unverified is fine for one owner account), because refresh tokens from an app left in "Testing" expire after 7 days. The adapter refreshes access tokens from the stored token. A Google `invalid_grant` sets the connection `NEEDS_RECONNECT` and returns a terminal error.
- **AC-15**: On a stable Vercel branch alias wired to a Neon preview branch, a Playwright run drives the real Razorpay test checkout and ends with the status page showing CONFIRMED and a Meet link. The Resend API reports the confirmation email for that booking, and a second attempt at the same slot is rejected as taken (taken slots stay visible on `/book` so this can be tried). The run first cancels or deletes earlier preview bookings so the 10 seeded slots never run out. Vercel Deployment Protection stays on, with Protection Bypass for Automation: the bypass secret is in the Razorpay webhook URL query, the Inngest Vercel integration handles Inngest, and Playwright sends the bypass header.
- **AC-16**: Every new environment variable is read only through the typed env module and a missing or malformed one stops the boot. CI supplies dummy values so the built app still boots in the Playwright checks.
- **AC-17**: The thread needs no Prisma migration. `prisma migrate diff` between the migrated database and `schema.prisma` is empty at the end of the build.

## Decision

**Chosen option**: Option 1: One real thread, thin at every layer, Razorpay Standard Checkout, Inngest for the follow up work.

Build `/book` (one page, one server action), the Razorpay webhook route, an Inngest function for the calendar event and confirmation email, and a small status page, all on the existing foundation. Slots come from a throwaway generator, expiry of unpaid holds is done lazily by the database path (no job yet), and the confirmation is driven only by the verified webhook, retried safely through `processedAt`.

**Implementation skills**: `razorpay-webhooks` (`hookdeck/webhook-skills`, `.agents/skills/razorpay-webhooks/`) · `inngest-setup` (`inngest/inngest-skills`, `.agents/skills/inngest-setup/`) · `resend` (`resend/resend-skills`, `.agents/skills/resend/`) · `gws-calendar` (`googleworkspace/cli`, `.agents/skills/gws-calendar/`) · `prisma-client-api` (`prisma/skills`, `.agents/skills/prisma-client-api/`) · `vercel-react-best-practices` (`vercel-labs/agent-skills`, `.agents/skills/vercel-react-best-practices/`) · `playwright-cli` (`microsoft/playwright-cli`, `.agents/skills/playwright-cli/`) · `shadcn` (`shadcn-ui/ui`, `.agents/skills/shadcn/`)

**Amendments to earlier specs** (recorded here, applied as a Follow up):
- Spec 0001 says a new hold first expires stale overlapping holds in the same transaction. The shipped `createBookingHold` does not. This build adds it (Build plan task 2).
- Spec 0002 AC-5 says a redelivered webhook is "not reprocessed". This build refines it: a row with `processedAt` set is never reprocessed, a row with `processedAt` null is re run, because every step is idempotent (AC-7).

## Feature design

**Data model sketch**: No schema change. This thread reads and writes only existing entities from spec 0002:

| Entity | How this thread uses it |
|---|---|
| `SessionType` | Read: the first bookable row by `sortOrder` gives duration and price. |
| `AvailabilitySettings` | Read: `holdLengthMinutes`, `bufferMinutes`. Not used for slot rules (the generator ignores it). |
| `CancellationPolicy` | Read: latest row with `effectiveFrom` at or before now, copied onto the booking. |
| `Booking` | Created `HELD`; name and email envelopes and `emailLookupHmac` written after the hold; then `CONFIRMED`, `calendarEventId`, `meetLink`, `calendarSyncStatus`. |
| `Payment` | Created `CREATED` with the Razorpay order id; set `CAPTURED` with the payment id. |
| `Refund` | Created only on a late payment. |
| `WebhookEvent` | Dedup and retry gate (`processedAt`). |
| `EmailLog` | One `CONFIRMATION` row per booking per `rescheduleCount`. |
| `GoogleConnection` | Singleton written by the CLI, read by the calendar adapter. |
| `AuditLog` | One `REFUND_ISSUED` row per automatic refund. |

**State transitions** (Booking, using only transitions spec 0002 already allows):
`HELD` → `CONFIRMED` (verified `payment.captured`, booking still `HELD`) · `HELD` → `EXPIRED` (set lazily by the next overlapping hold, never by a job here) · `HELD` → `CANCELLED` by `SYSTEM` (order creation failed). A `HELD` booking whose time has passed but that nobody has overlapped is still `HELD`, still owns its slot, and is still confirmed if payment arrives, because nobody else lost anything. `EXPIRED` and `CANCELLED` are terminal: a payment against them is refunded, never revived.

**API surface**:
| Endpoint | Method | Key inputs | Key outputs | Auth | Key errors |
|---|---|---|---|---|---|
| `/book` | GET | none | slot list, form | public | none |
| server action `startBooking` | POST | `slotStart` ISO string (req), `preferredName` string (req), `email` string (req), `timeZone` IANA string (req) | redirect to `/booking/<joinToken>?pay=1` | public (no rate limit this thread, see Follow up) | `INVALID_INPUT`, `SLOT_TAKEN`, `PAYMENT_UNAVAILABLE` |
| `/booking/[joinToken]` | GET | `joinToken` path (req) | state, date and time, Meet link, `orderId`, `keyId` for the pay button while `HELD` | bearer by token (unguessable) | 404 unknown token |
| `/api/webhooks/razorpay` | POST | raw body (req), `X-Razorpay-Signature` (req), `X-Razorpay-Event-Id` (req) | 200 empty | HMAC signature | 400 bad or missing signature or event id, 500 on a retryable failure so Razorpay redelivers |
| `/api/inngest` | GET, POST, PUT | Inngest protocol | Inngest protocol | Inngest signing key | 401 bad signature |
| `pnpm google:connect` | CLI | OAuth consent in a browser | writes `GoogleConnection` | the engineer's machine | exits non zero and writes nothing on failure |

Adapters (shared layer, each with the typed retryable or terminal error shape from spec 0001, never a bare throw across the boundary): `PaymentProvider.createOrder(input, idempotencyKey)`, `PaymentProvider.refund(paymentId, amount, idempotencyKey)`, `CalendarProvider.createEvent(input)`, `EmailProvider.send(input, idempotencyKey)`. Signature verification is a pure function, not an adapter method.

**Webhook handler order** (verify first, parse second, handle idempotently third):
1. Read the raw body as text. Verify the signature. Fail: 400.
2. Read `x-razorpay-event-id`. Missing: 400.
3. Insert `WebhookEvent` (redacted payload). On a unique conflict: processed row means return 200, unprocessed row means continue.
4. Handle only `payment.captured` and `order.paid` (store, mark processed, 200 for any other type). `payment.failed` is stored and acknowledged with no state change, since Razorpay lets the visitor retry on the same Order.
5. Find `Payment` by `payload.payment.entity.order_id`. Unknown order: log, mark processed, 200.
6. Open a transaction and lock the `Payment` row. If the amount or currency mismatch: log and stop (AC-9).
- [x] 7. If `Payment.razorpayPaymentId` equals the incoming payment id: re run, skip to sending the Inngest event. Otherwise if the booking is `HELD`: set `Payment` `CAPTURED` and `Booking` `CONFIRMED` in this transaction, then send the Inngest event (deterministic id) after commit. Otherwise (booking `EXPIRED`, `CANCELLED`, or `CONFIRMED` by another payment id): refund path (AC-9).
- [x] 8. Set `processedAt`. Any retryable failure before this returns 500.
Both route files declare the Node runtime and are dynamic.

**Value sourcing** (every value each action produces, computes, or displays, traced to its source):
| Action | Value produced / displayed | Source |
|---|---|---|
| Generate slots | Each slot start | The next 5 IST calendar days from tomorrow at 10:00 and 15:00 IST, built from `now` in `Asia/Kolkata`; tomorrow onward always clears `minNoticeMinutes`, so notice is not checked |
| Generate slots | Slot end | Start + `SessionType.durationMinutes` of the first bookable row by `sortOrder` |
| Create hold | `sessionTypeId`, `priceInPaise`, `gstRatePercent` | Copied from that `SessionType` row at hold time (spec 0002) |
| Create hold | `cancellationPolicyId` | Latest `CancellationPolicy` with `effectiveFrom` at or before now (spec 0002) |
| Create hold | `holdExpiresAt` | now + `AvailabilitySettings.holdLengthMinutes` |
| Create hold | `blockedRange` | Computed inside `createBookingHold` from `bufferMinutes` (spec 0002) |
| Create hold | `timeZone` | Hidden form field set from the browser's `Intl.DateTimeFormat().resolvedOptions().timeZone`, validated as an IANA zone on the server, falling back to `Asia/Kolkata` |
| Create hold | `consentVersion` | The constant `TRACER_CONSENT_VERSION = "tracer-0"`, a placeholder replaced by item 6 |
| Create hold | Booking `id` | Generated by the caller (`randomUUID`) before the insert and passed into `createBookingHold` |
| Create hold | `clientName`, `clientEmail` envelopes, `emailLookupHmac` | Form input, encrypted by `encryptField(plaintext, bookingId, fieldName)` using that pre generated id and written in the same insert; HMAC by `hmacEmail` |
| System cancel | `cancelledAt`, `cancelledBy` | now; the literal `SYSTEM` |
| Open checkout | Checkout `timeout` | Seconds between now and `Booking.holdExpiresAt` |
| Status page | Processing state | The `?paid=1` flag set by the checkout success callback, while the booking is still `HELD` |
| Late refund | Refund idempotency key | `refund-<razorpayPaymentId>` (one per captured payment); the same id kept in the refund notes |
| Calendar adapter | OAuth scope, calendar id | `calendar.events`; the id typed into the CLI and stored in `GoogleConnection.calendarId` |
| Create order | Amount, currency, receipt | `Booking.priceInPaise`, the literal `INR`, `bookingId` |
| Create order | Idempotency key | `order-<bookingId>` |
| Open checkout | Razorpay key id, order id | `RAZORPAY_KEY_ID` read on the server and passed as a prop; `Payment.razorpayOrderId` found by `bookingId`. No customer prefill (data minimisation) |
| Webhook | Event id | `X-Razorpay-Event-Id` header |
| Webhook | Which payment and booking | `payload.payment.entity.order_id` matched to `Payment.razorpayOrderId`, then `Payment.bookingId` |
| Webhook | Paid amount and currency | `payload.payment.entity.amount` and `.currency`, compared to `Payment.amountInPaise` and `INR` |
| Late refund | Amount, key | `Payment.amountInPaise`; `refund-<razorpayPaymentId>` |
| Inngest event | Event id, payload | `booking-confirmed-<bookingId>`; `{ bookingId }` only |
| Calendar event | Start and end | `lower` and `upper` of `Booking.timeRange`, read by raw SQL (Prisma cannot read the `Unsupported` column) |
| Calendar event | Event id | `bookingId` with dashes removed (32 hex characters, valid for Google) |
| Calendar event | Calendar | `GoogleConnection.calendarId` |
| Calendar event | Title | `HearMe session with ` + decrypted `clientName` |
| Calendar event | Meet request id | `bookingId` (so a retry never makes a second Meet) |
| Confirmation email | Recipient | Decrypted `clientEmail` |
| Confirmation email | Sender | `RESEND_FROM_EMAIL` (the Resend test sender on preview) |
| Confirmation email | IST time and client time | `timeRange` formatted in `Asia/Kolkata` and in `Booking.timeZone` |
| Confirmation email | Links | `meetLink` column when synced; `APP_BASE_URL` + `/booking/<joinToken>` |
| Confirmation email | Idempotency key | `CONFIRMATION:<bookingId>:<rescheduleCount>` |
| Status page | State shown | `Booking.status`, `calendarSyncStatus`, `meetLink`, `holdExpiresAt` |
| Status page | Polling stop | Final state reached, or 2 minutes elapsed on the client |

**Key invariants**:
- The confirming transaction locks the `Payment` row and then the `Booking` row, so a concurrent lazy expiry either finishes first (the payment is refunded) or waits (the hold is refused). A captured payment always ends with either a `CONFIRMED` booking or exactly one refund row.
- A booking becomes `CONFIRMED` only inside the webhook handler, only from `HELD`, only after the signature, the dedup row, and the amount check pass. The browser callback and the status page never write state.
- At most one `CONFIRMED` booking per overlapping range, enforced by the exclusion constraint (spec 0002), never by application checks.
- A `WebhookEvent` with `processedAt` set is never reprocessed; one with `processedAt` null always is. Every step in the handler is idempotent (unique keys, `WHERE status = 'HELD'` guards, deterministic Inngest event id).
- A calendar or email failure never changes `Booking.status`.
- Nothing personal reaches Inngest, Razorpay notes, `WebhookEvent`, `AuditLog`, or logs.

**Security model**:
- Compliance scope: India's DPDP Act (personal data) and card payments. Card data never touches HearMe: it is entered inside Razorpay's hosted modal, which keeps HearMe at the lightest PCI level (SAQ A, the self assessment for merchants who never handle card data).
- The booking and status pages are public. The status page is protected only by the unguessable `joinToken` and shows no name or email. The Meet link is visible to whoever holds the token, which is the same trust as the link in the email.
- The webhook trusts only a valid HMAC signature. `/api/inngest` trusts only Inngest's signing key. Both are excluded from the hostname rewrite and middleware (spec 0001).
- Secrets live only in environment variables. The Google refresh token is stored as an encrypted envelope (spec 0002). The Google calendar is a dedicated one, with no attendees, so the client is never added and personal calendars are never read.
- Every automatic refund writes an `AuditLog` row (spec 0002 security model).
- Logging uses a small structured logger with a redaction list (name, email, phone, note, tokens, auth headers, signature headers), per spec 0001. Raw webhook bodies are never logged.

**Configuration required**:
- `RAZORPAY_KEY_ID`: public key id, passed to the checkout component by the server
- `RAZORPAY_KEY_SECRET`: server side API secret for orders and refunds
- `RAZORPAY_WEBHOOK_SECRET`: signing secret for the webhook, set in the Razorpay dashboard
- `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`: OAuth client used by the CLI and the adapter
- `INNGEST_EVENT_KEY`, `INNGEST_SIGNING_KEY`: send events and verify the serve endpoint
- `RESEND_API_KEY`, `RESEND_FROM_EMAIL`: email sending and the sender address
- `APP_BASE_URL`: absolute origin for links in the email (the stable preview alias on preview)
- `VERCEL_AUTOMATION_BYPASS_SECRET`: Protection Bypass for Automation secret, used in the Razorpay webhook URL and by Playwright (preview and CI only)
- `E2E_EMAIL_RECIPIENT`: CI only, the Resend account owner's address, which the Playwright run enters as the client email
- Prerequisites to create before coding: a Razorpay test account with automatic payment capture turned on (without it `payment.captured` never fires) and the webhook pointed at the stable alias, subscribed to `payment.captured`, `order.paid` and `payment.failed`; a Google Cloud OAuth client (consent screen "In production") and a dedicated "HearMe sessions" calendar; an Inngest account integrated with the Vercel project; a Resend account (the test sender delivers only to the account owner's email).

**Critical test scenarios** (each maps to an acceptance criterion in `## Requirements`):
- Happy path: on the stable preview alias, Playwright picks a slot, enters details, pays with the Razorpay test card, and the status page reaches CONFIRMED with a Meet link; the Resend API shows the email, verifies **AC-1**, **AC-4**, **AC-5**, **AC-8**, **AC-10**, **AC-12**, **AC-13**, **AC-15**.
- Failure case: a second attempt at the same slot while the first is held or confirmed shows "slot taken" with no extra booking row, verifies **AC-2**, **AC-15**.
- Failure case (Vitest, real Postgres, synthetic signed payloads): the same event id delivered twice, including two at the same moment, confirms once; a row left with `processedAt` null is re run; a bad signature writes nothing, verifies **AC-6**, **AC-7**, **AC-8**.
- Failure case (Vitest): a re run after a crash following the confirming commit resends the Inngest event and does not refund a `CONFIRMED` booking, verifies **AC-9**.
- Failure case (Vitest): `payment.captured` for an `EXPIRED` booking creates one refund and one audit row and never confirms; a second delivery does not refund again; a second capture by a different payment id on a `CONFIRMED` booking is refunded, verifies **AC-9**.
- Concurrency (Vitest, real Postgres): many parallel holds on free and overlapping slots produce exactly one winner per slot, and free slots are not reported taken beyond the 3 retries, verifies **AC-2**.
- Privacy (Vitest): a real `payment.captured` sample (with `card`, `bank`, `wallet`, `acquirer_data`) stored through `redactWebhookPayload` holds no personal field, verifies **AC-3**.
- Failure case (Vitest, adapter stubbed): a terminal calendar error leaves the booking `CONFIRMED` with `FAILED` sync and still sends the email, verifies **AC-11**.
- Failure case (Vitest): an Inngest retry after the email was sent sends no second email, verifies **AC-12**.
- Privacy: after a full booking, no name or email appears in plaintext in any table, the stored webhook payload, the Inngest event, or captured logs, verifies **AC-3**.
- Config: booting with a missing new variable fails with a clear error, verifies **AC-16**.

## Build plan

Order follows Tracer Bullet: light the whole pipe with the thinnest real version of each layer first, then thicken. Four runnable milestones, each ending with something you can see work. Tasks are tagged with the criteria they satisfy.

**Milestone 1: A held slot with a real Razorpay order**
- [x] 1. Install `razorpay`, `inngest`, `resend`, `@googleapis/calendar`, `google-auth-library`. Extend the env module with the new variables and add dummy values to the CI env block, satisfies **AC-16**
- [x] 2. Extend `createBookingHold` to (a) set overlapping `HELD` rows with an elapsed `holdExpiresAt` to `EXPIRED` in the same `SERIALIZABLE` transaction before the insert, and (b) accept a caller generated booking id plus the name and email envelopes and `emailLookupHmac` so the hold is a single insert. Add tests, including the parallel holds test, satisfies **AC-2**, **AC-3**
- [x] 3. Add the redacting structured logger in the shared layer, satisfies **AC-3**
- [x] 4. Add the pure slot generator (IST, tomorrow plus 4 days, 10:00 and 15:00) with unit tests, satisfies **AC-1**
- [x] 5. Define the `PaymentProvider` interface and the Razorpay implementation (`createOrder`, `refund`, typed retryable or terminal errors, idempotency key per call), satisfies **AC-4**, **AC-9**
- [x] 6. Build `/book` (taken slots stay visible) and the `startBooking` server action: validate, read `SessionType`, `CancellationPolicy` and `AvailabilitySettings`, generate the booking id, encrypt name and email and compute `emailLookupHmac`, hold in one insert, create the Order and `Payment` row, cancel the hold (with `cancelledAt`) on order failure, redirect, satisfies **AC-1**, **AC-2**, **AC-3**, **AC-4**

**Milestone 2: Pay, verify, confirm**
7. Build the Razorpay checkout launcher (client component loading `checkout.js`, opened from the status page with the order id, key id and remaining hold seconds as props, success callback only navigates to `?paid=1`), satisfies **AC-5**
8. Build `/booking/[joinToken]` with the state views, the "Complete payment" button while `HELD`, and the 2 second, 2 minute refresh loop, satisfies **AC-13**
- [x] 9. Build the pure signature verifier and `POST /api/webhooks/razorpay` per the handler order: dedup with the `processedAt` gate, `Payment` row lock, identity then status branching, confirming transaction, amount check, late payment refund (row inserted `PENDING` first, existing refunds listed before a retry) with `AuditLog`, deterministic Inngest event send, `processedAt` last, satisfies **AC-6**, **AC-7**, **AC-8**, **AC-9**, **AC-10**
- [x] 10. Vitest integration suite on real Postgres with synthetic signed webhooks: double and simultaneous delivery, unprocessed redelivery, re run after crash not refunding, bad signature, late payment refund once, second capture by a different payment id, amount mismatch, real sample redaction, satisfies **AC-3**, **AC-6**, **AC-7**, **AC-8**, **AC-9**

**Milestone 3: Calendar and email follow up**
- [x] 11. Add `pnpm google:connect` (OAuth consent, encrypted refresh token, calendar id into `GoogleConnection`) and the `CalendarProvider` interface and Google implementation (deterministic event id, Meet request, treat an id conflict as "fetch the existing event", `invalid_grant` marks `NEEDS_RECONNECT`), satisfies **AC-10**, **AC-14**
- [x] 12. Define the `EmailProvider` interface and the Resend implementation (idempotency key header, typed errors), and the plain confirmation email template (IST and client time, Meet link when present, status link, no note), satisfies **AC-12**
- [x] 13. Add the Inngest client and the `/api/inngest` route (excluded from the hostname rewrite), and the `booking/confirmed` function with two steps: create the calendar event and update the booking, then upsert the `EmailLog` row (`QUEUED`), skip if `SENT`, send with the stored key and mark `SENT`. Retries are capped at 3; retryable errors retry, the final attempt and terminal calendar errors record `FAILED` and return a value so the email step still runs, satisfies **AC-10**, **AC-11**, **AC-12**
- [x] 14. Vitest tests for the function with adapters stubbed: calendar terminal failure still emails, retry after send does not email twice, satisfies **AC-11**, **AC-12**

**Milestone 4: Deployed preview and proof**
15. Create the long lived branch with a stable Vercel alias, a Neon preview branch (migrated and seeded), the Vercel environment variables, Protection Bypass for Automation, the Razorpay test webhook (automatic capture confirmed on, event id header confirmed on a test delivery), the Inngest Vercel integration, and the Google consent screen in production, satisfies **AC-14**, **AC-15**
16. Add the Playwright spec that first cancels earlier preview bookings, then drives the real Razorpay test checkout on the alias, asserts CONFIRMED with a Meet link, asserts the email through the Resend API, and asserts a second attempt at the visible taken slot is rejected. Run it as a separate CI job for that branch only, using repository secrets, with 2 retries, satisfies **AC-15**
17. Check privacy (no plaintext name or email in tables, webhook payloads, Inngest events or logs) and confirm `prisma migrate diff` is empty, satisfies **AC-3**, **AC-17**

## Consequences

**Positive**:
- Every later slice thickens a proven pipe: the first payment, webhook, calendar event and email have already worked together on a real deployment, so surprises from the providers surface now, not in Slice 2.
- A late or duplicated payment is handled by design (refund, retry gate), not left for item 12 to discover.
- No schema change, so spec 0002 is validated by use before more features depend on it.

**Negative / tradeoffs**:
- The public `startBooking` action has no rate limit this thread (your choice, deferred to item 12). Anyone who finds the preview could hold every slot for 10 minutes at a time. Acceptable only because the preview sits behind deployment protection, uses Razorpay test mode and holds no real client data.
- Unpaid holds are only cleared lazily by the next overlapping hold. A `HELD` row can sit past its expiry indefinitely, and the status page still shows it as waiting. The countdown and the cleanup job arrive in item 12.
- The real checkout Playwright run needs live provider secrets in CI, drives Razorpay's pages, and can be flaky. It runs only on the preview branch with retries, so it informs, not blocks, unrelated work. Duplicate delivery and late payment cannot be produced through a real checkout, which is why the Vitest suite exists too.
- Throwaway pieces will be replaced: the slot generator (item 10), the single page form and `tracer-0` consent value (items 6, 9, 11), the status page (item 14), the one off Google CLI (item 26).
- The Resend test sender delivers only to the Resend account owner's address, so the email proves the pipe but not deliverability to other inboxes (item 28).
- The webhook ties confirmation to a database write followed by an event send, so correctness depends on the idempotent steps staying idempotent as later specs add to them.

**Neutral**:
- Five new runtime dependencies and seven new environment variable groups land at once, because the first real booking needs all four providers.
- Razorpay's event id header (`X-Razorpay-Event-Id`) is the dedup key; confirm it against the Razorpay dashboard test delivery during task 15.

## Follow-up

- [ ] Rate limit `startBooking` with Upstash when item 12 builds the real hold countdown (deferred from this thread by choice).
- [ ] Update spec 0001 (hold creation expires stale holds, now actually implemented) and spec 0002 AC-5 (the `processedAt` retry gate) so the earlier specs match the code. Also record that `createBookingHold` now takes a caller generated id and the encrypted fields.
- [ ] Re check the current Razorpay docs during build for refund idempotency and the event id header; this spec assumes no refund idempotency key and that `X-Razorpay-Event-Id` exists.
- [ ] Considered and not chosen: letting the webhook send one Inngest event and run confirm, refund, calendar and email as Inngest steps. It would remove the `processedAt` gate; revisit in item 12 or 13 if the gate proves awkward.
- [ ] Item 6 replaces `TRACER_CONSENT_VERSION` and adds the real consent wording before any real client pays. Until then the preview is test mode only.
- [ ] Item 10 replaces the slot generator; item 11 replaces the single page form and adds the consent checkboxes and note; item 14 replaces the status page; item 13 may add the stable `/j/<token>` route in front of the same token; item 26 replaces the Google CLI with the admin connect flow.
- [ ] Item 17 and item 12 own the Inngest cleanup jobs; item 28 owns sending domain, DNS and live keys.
- [ ] Name Razorpay (India), Resend and Inngest (outside India) and Google (global) in the privacy notice per the residency map in spec 0001.
- [ ] Skills `razorpay-webhooks`, `inngest-setup`, `resend`, `gws-calendar` are installed and listed in root `AGENTS.md`; payment and email conventions may later deserve nested `src/payments/AGENTS.md` and `src/email/AGENTS.md` once code exists there (owned by `/sync`).

- [ ] From the 2026-11-24 review: a refund that Razorpay reports as `pending` is never reconciled; subscribe to `refund.processed` and `refund.failed` or add a reconciliation job (item 12).
- [ ] From the 2026-11-24 review: the Razorpay refund call runs inside the lock holding transaction with no HTTP timeout. Move it outside with a claimed row once the SDK timeout is set; the list before refund check makes that safe.

## Rationale

Reasoning, the options considered, and the sources for every pick above: see [rationale.md](rationale.md).
