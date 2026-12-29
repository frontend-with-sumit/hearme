# 0008. Booking step 3: your details

**Date**: 2026-12-28
**Status**: Accepted

## Summary

This designs the third screen of the booking flow, where a visitor gives a name, an email, an optional phone number and an optional short note, and ticks two consent boxes. It replaces today's placeholder form. Pressing "Continue to payment" now takes the hold on the chosen time with the details already encrypted, and nothing more: the Razorpay order is created later, on the pay page. A visitor who goes back and submits again updates the same hold instead of clashing with it, and a rate limit stops one person from holding many slots. The screen works without scripts and is built to the Figma frame "3 · Minimal details".

## Requirements

**User stories**:
- As a visitor, I want to give only what is needed (a name she can use and an email) and see clearly what is optional, so that booking feels light and I am never asked for more than I want to share.
- As a visitor, I want to know what happens to a note and a phone number I add (who reads it, how long it is kept), and to tick the age and terms boxes myself, so that I give consent knowingly.
- As a visitor on a phone, with a screen reader, or without scripts, I want to fill in the form, see clear errors and keep what I typed, so that I am never blocked.
- As the listener, I want the contact details, phone and note stored encrypted from the first moment, and one visitor unable to hold my whole calendar, so that my clients' privacy and my availability are protected.

**Acceptance criteria** (the contract, each criterion is IDed and independently checkable):
- **AC-1**: `/book?step=details&session=<id>&slot=<utc>&tz=<zone>` with a valid session and a still open slot shows step 3, built to the Figma frame "3 · Minimal details" (node `4:233` in file `HpHZNlRSHt2aec0CflECzs`, page "Booking flow"): the shell reads "3/4" with three filled segments; the Back link goes to step 2 with `session`, `tz` and `slot` kept, and `hold` too when the address has one (step 2 and its links carry `hold` through unchanged, and ignore it otherwise); the page's one `h1` is "Just two things."; under it a summary pill shows the chosen day, time range and length ("Thu 8 Oct · 4:30–5:30 PM IST · 60 min"); then the name field, the email field, the phone disclosure, the note field with its warning and counter, the two consent boxes, and a footer "Continue to payment" button. It matches the Figma screenshot at 375px and 1280px, light and dark (checked by a side by side compare), and uses design system parts and tokens only (Figma shows a screen that is 390 wide; desktop reuses the same centred column). The summary pill shows the time in the visitor's zone and, when that zone is not IST, also in IST, built from the same helpers as the old placeholder (spec 0007 AC-7); Figma draws IST only, so this is a deliberate addition. A `step=details` address with a missing, bad or no longer open `slot` still shows step 2 with its alert (spec 0007 AC-5 and AC-7), never an error page, and a bad `session` follows spec 0006 AC-4.
- **AC-2**: The fields follow Figma's labels and help text. **Name**: label "What should she call you?", required, trimmed, 1 to 80 characters counted the same way as the note, help text "A first name or nickname is fine. It doesn't have to be your real name." **Email**: label "Email", required, a valid address of at most 254 characters, help text "For your confirmation, Meet link and one reminder. Never shared, no newsletters." **Phone**: a native `<details>` disclosure labelled "Add a phone number (optional)", closed by default and open again when the field holds a value or an error; the field is optional, and a value is accepted when, after removing spaces, dashes, dots and brackets, it is an optional leading `+` followed by 7 to 15 ASCII digits (`0` to `9` only); it is stored as that cleaned value. **Note**: optional, labelled "Is there anything you'd like her to know before the conversation? (Optional)", a multi line field of at most 280 characters, counted as Unicode characters (code points) after turning every line break (`CRLF`, which a form post sends) into one `LF` and trimming, with no `maxlength` on the field itself (a browser limit counts UTF-16 units and would block valid emoji text, so only the live counter and the server enforce it), with the amber warning "A line is plenty. Please don't include passwords, bank or card details, medical records or other highly sensitive information. You can tell her on the call. Deleted 7 days after your session." and a counter "54 / 280". An empty note or phone is stored as nothing (`null`), never as an empty encrypted value. Every limit is enforced on the server, whatever the browser does.
- **AC-3**: Consent is two required boxes, both unticked on first render: "I'm 18 or over." and "I understand this is a supportive conversation, not therapy, diagnosis, or medical, legal, financial or emergency help, and that any decisions are my own. I've read the service terms and privacy notice." (the second links the Service terms and Privacy notice, opening in a new tab, as spec 0005 AC-5 does today). Each box has its own error ("required"), a stale `consentVersion` is refused with the existing "terms have changed" message, and the server checks all of it before anything is written. `CONSENT_VERSION` moves to the build date with a new `consent-history.json` entry once the copy is final, and the consent history guard, word rule test and launch guard still pass (spec 0005 AC-8, AC-10, AC-11). The stored `consentVersion` is the version both boxes were shown with.
- **AC-4**: A valid submit takes the hold and nothing else. In one insert, `startBooking` creates one `Booking` in `HELD` with `clientName`, `clientEmail`, `clientPhone` (when given) and `note` (when given) each stored as its own encrypted envelope bound to the booking id and the field name, `emailLookupHmac`, the validated `timeZone`, the `consentVersion`, and `holdExpiresAt` of now plus `holdLengthMinutes`. It makes no Razorpay call and writes no `Payment` row. It then redirects to `/booking/<joinToken>?pay=1`. A submit is refused when it is not valid, and then nothing is written.
- **AC-5**: `startBooking` still checks the chosen time against the same pure availability function the page uses, on freshly loaded data (spec 0007 AC-8). A visitor's own hold must never make their own time look taken: when the address or form carries a `hold` that names a `HELD`, unexpired booking for the same session and start, that booking is left out of the availability input (and out of the `maxPerDay` count) on the step 2 render, the step 3 render and the action. So `loadAvailability` also selects each booking's `id` (still schedule columns only, AC-10). A time that is not open returns `SLOT_TAKEN`, shown as "That time was just taken. Please choose another." with a link back to step 2 built from the form's own `sessionTypeId` and `timeZone`. Unusable hours show "Booking is not open right now. Please check back soon." and log an error. The database exclusion constraint stays the final judge of a race, and its `SLOT_TAKEN` shows the same way.
- **AC-6**: Back and submit again does not clash with the visitor's own hold. A hold carries its `joinToken` in a `hold` address value, carried through step 2 (AC-1), and in a hidden form field. When the form arrives with `hold=<joinToken>`, the server runs one conditional update: `UPDATE ... WHERE id = <that booking> AND status = 'HELD' AND holdExpiresAt > now()` with the same session and start as the form. It rewrites `clientName`, `clientEmail`, `emailLookupHmac`, `clientPhone`, `note` (set to `null` when the visitor removed it), `consentVersion` and `timeZone`, each field re encrypted with the booking id, and keeps `holdExpiresAt`, the price snapshot and `joinToken` (a resubmit never extends a hold). One row updated means success: redirect to the same `joinToken`. Zero rows updated (the hold expired, was cancelled, or was confirmed in the meantime) means it falls through to AC-4. When the old hold is `HELD` for a different time, it is cancelled (`SYSTEM`) inside the same serializable transaction, before the new insert (so an overlapping old hold can never block the new one), as a conditional `status = 'HELD'` update; if the old booking is no longer `HELD` the cancel is skipped. A payment captured later on the cancelled hold's order follows the existing refund path for a slot that is gone (spec 0004). A `hold` for a booking that is `CONFIRMED` or in payment processing never reaches the form: step 3 shows a link to `/booking/<joinToken>` instead, and the action redirects there, never "just taken". A `hold` value that is not a known booking is ignored, never an error. Until item 12 builds the Figma step 4 screen, the pay page shows a "Change your details" link to this address for a `HELD` booking.
- **AC-7**: The pay page creates the order. The order is no longer created in step 3. When `/booking/<joinToken>?pay=1` shows a `HELD` booking whose hold has not expired and that has no `Payment` row, the checkout launcher calls a server action `startPaymentAction(joinToken)`, which reads the `Payment` row first and, if there is none, creates the Razorpay order and the row with the same key as today (`order-<bookingId>`). Razorpay does not enforce that key, so two calls at once (a double effect, two tabs) could create two orders: the second insert fails on the unique key, the action then re reads and returns the row that won, logs the orphan order (booking id and order id only), and never opens checkout with the losing order id. The page itself writes nothing (a refresh or a prefetch never creates an order). What the page shows with no order: `HELD` and alive, the launcher in create mode with the "Change your details" link; `PAYMENT_UNAVAILABLE`, a calm retry message with a retry button and the hold kept until it expires (it is not cancelled at once); `NOT_PAYABLE` (not `HELD`, or the hold has expired), the page refreshes into the status view and no order is created. With scripts off, the page says payment needs scripts, because Razorpay checkout needs them.
- **AC-8**: A submit passes two guards before anything is written, after the form passes schema and consent validation (so typing mistakes never use up the allowance). **Rate limit**: the key is a keyed hash of the client IP, read from `x-real-ip`, else the first entry of `x-forwarded-for`, with an IPv6 address shortened to its /64 first so one host cannot rotate addresses; the window is 5 submits per 10 minutes sliding, and resubmits count. With no usable address the key is the fixed value `unknown` in local runs and CI, and on Vercel the submit fails closed. Over the limit returns "We're getting a lot of requests. Please wait a few minutes and try again." with nothing written. The limiter is a small port (`RateLimiter`) with an Upstash Redis implementation for preview and production and an in memory one for local runs and CI, injected like the payment provider. If Upstash is unreachable or slower than 1 second the submit fails closed with the same calm message, an error is logged (no personal data) and Sentry gets it; the Upstash library lets a request through when its own timeout fires, so the implementation wraps the call in its own timeout and checks the result's reason explicitly, and a test with a slow fake proves it. **Hold cap**: a second guard in the database that works when Redis is down: at most 1 active `HELD` booking per `emailLookupHmac` (the visitor's own hold being updated does not count) and at most 30 active holds in total. Over either returns one neutral message, "We can't hold a time for you right now. Please try again in a few minutes.", so it never reveals whether an address has a live hold, with nothing written (`HOLD_LIMIT`). The step 3 page view is not rate limited.
- **AC-9**: Step 3 works without scripts. The form is a plain post to the server action (`<form action>`, which today's form does not have), the two consent boxes are native checkboxes (today's Radix checkbox needs scripts), errors render on the server first in the content, and the typed name, email, phone, note and both consent boxes are kept after an error (the values come back in the action result of that one request and are never put in the address). With scripts, the form keeps its values by not resetting after an action (as today, spec 0005 AC-5), the counter updates live, an invalid submit moves focus to the error message, and the submit button shows a pending state.
- **AC-10**: Step 3 exposes and stores no more than it must. No name, email, phone or note appears in the address, a log line, a Sentry event, an analytics event, an email subject or a cache. Logs carry field names and booking ids only. The step 3 page, the pay page and the `/booking/*` pages send `Cache-Control: no-store`, set by a `headers()` rule in `next.config.ts` rather than relying on a dynamic render, and every page that carries a `joinToken` sends `Referrer-Policy: strict-origin` so the token does not leak through the Referer header to Razorpay's checkout script or any link that leaves the site. The client IP is used only to build the rate limit key: it is hashed with the current HMAC key, kept only as a Redis key with an expiry equal to the window, and never written to the database. Nothing on any public read selects `clientPhone` or `note`, and the note stays readable only to the `OWNER` role (spec 0002). The page sets no cookie and loads no third party script.
- **AC-11**: Every visitor facing phrase is a named plain string in `src/legal/content/snippets.ts` with the Figma wording as draft copy (heading, summary parts, labels, help text, the phone link, the note warning and counter, both consent labels, all errors, the rate limit message, the pay retry message, the "Change your details" link), tokens filled at render. The note warning promises "Deleted 7 days after your session", and the job that does it (item 17) is not built, so the launch guard must fail a live payments build until that job exists (see Follow-up). The email help text promises "one reminder", which item 25 may change.
- **AC-12**: The screen meets WCAG 2.2 AA: every field has a visible label and is linked to its help and error text with `aria-describedby`; required and optional are stated in words; an invalid submit moves focus to a message that names the first problem; the two consent boxes are native checkboxes with their own labels and errors; the phone disclosure is a native `<details>` that works by keyboard; the counter is announced only when the visitor is within 20 characters of the limit; every target is at least 44px; the amber warning and every text keep AA contrast in light and dark; and there is no horizontal scroll at 375px or 1280px.
- **AC-13**: Tests cover: the input schema (name and email limits, phone cleaning and its edges, note counting with emoji and line breaks, both consent boxes, a stale consent version); `startBooking` creating a hold with every field encrypted and no `Payment` row, `SLOT_TAKEN` for an unopen and a raced time, and the update in place cases (same hold, expired hold, different time, unknown token, cancelled old hold); `startPaymentAction` creating one order for repeated and concurrent calls (the loser re reads the winner) and refusing an expired or non held booking; the own hold excluded from availability on step 2, step 3 and the action; the rate limiter port with a fake (under the limit, over it, a slow fake that would otherwise be let through, a failing limiter, no usable address) and the database hold caps (one per email, the global cap, the own hold not counted); the consent version history guard; and a Playwright run with scripts on and one with scripts off that fills the form, sees the errors, survives bad parameters, goes back and submits again, and reaches the pay page with the time fixed.

## Decision

**Chosen option**: Option 1: Hold only in step 3, update the same hold in place, create the order on the pay page.

Step 3 collects the details, encrypts them, takes the one hold, and hands over to the pay page, which creates the Razorpay order the first time it is needed; a resubmit updates the same hold, and a rate limit plus a database hold cap sit in front of the submit. (basis: spec 0007's rule that the hold is created at step 3 together with the details, spec 0004's rule that a booking never exists without contact details, idempotency keys for money operations)

**Implementation skills**: `vercel-react-best-practices` (`vercel-labs/agent-skills`, `.agents/skills/vercel-react-best-practices/`) · `tailwind-design-system` (`wshobson/agents`, `.agents/skills/tailwind-design-system/`) · `shadcn` (`shadcn-ui/ui`, `.agents/skills/shadcn/`) · `prisma-client-api` (`prisma/skills`, `.agents/skills/prisma-client-api/`) · `upstash-ratelimit-js` (`upstash/skills`, `.agents/skills/upstash-ratelimit-js/`) · `playwright-cli` (`microsoft/playwright-cli`, `.agents/skills/playwright-cli/`)

**Design source**: Figma file `HpHZNlRSHt2aec0CflECzs` ("HearMe UI"), page "Booking flow", frame "3 · Minimal details" (node `4:233`, 390 wide, phone only). Desktop reuses the same centred column. Read it with `get_design_context` when building.

## Rationale

Reasoning and options: see [rationale.md](rationale.md).

## Feature design

**Data model sketch**:
No new table or column. The `Booking` row already has the columns this step fills, and the build reuses them:

| Field | Filled at step 3 | Rules |
|---|---|---|
| `clientName` (jsonb envelope) | yes | encrypted, AAD = booking id + `clientName` |
| `clientEmail` (jsonb envelope) | yes | encrypted, AAD = booking id + `clientEmail` |
| `emailLookupHmac` | yes | `HMAC(email)` with the current key, as today |
| `clientPhone` (jsonb envelope, nullable) | only when given | cleaned value, encrypted, AAD = booking id + `clientPhone`; erased with the other contact details (spec 0002 AC-7) |
| `note` (jsonb envelope, nullable) | only when given | up to 280 characters, encrypted, AAD = booking id + `note`; erased on the 7 day note timer (spec 0002 AC-7) |
| `consentVersion` | yes | the version both boxes were shown with |
| `timeZone` | yes | the validated `tz` (spec 0007) |
| `status`, `holdExpiresAt` | yes | `HELD`; now plus `holdLengthMinutes`, never extended by a resubmit |

The rate limit counters live only in Redis, keyed by a keyed hash of the IP, expiring with the window. `pnpm migrate:diff` stays empty.

**State transitions**: the booking states are unchanged (`HELD` then `CONFIRMED`, `EXPIRED` or `CANCELLED`, spec 0004). What changes is who does what:

| Step | Before | After |
|---|---|---|
| Step 3 submit | hold, Razorpay order and `Payment` row | hold only |
| Pay page, first view | shows checkout if an order exists | creates the order once, then shows checkout |
| Step 3 submit again with `hold` | a second hold that clashes with the first | the same hold is updated in place |

The address is still the whole state of the form:

| Address | Shows |
|---|---|
| `/book?step=details&session=<id>&slot=<utc>&tz=<zone>` | Step 3 with the time fixed |
| `…&hold=<joinToken>` | Step 3 that updates that hold on submit (the form carries the token in a hidden field); step 2 carries the value through and treats that hold as open (AC-5). For a paid or processing booking, a link to its status page instead |
| `…` with a bad, missing or closed `slot` | Step 2 with the alert (spec 0007) |

**API surface**:
| Endpoint | Method | Key inputs | Key outputs | Auth | Key errors |
|---|---|---|---|---|---|
| `/book` (server rendered page) | GET | `step`, `session`, `slot`, `tz`, `hold` (all optional, first value if repeated) | step 1, 2 or 3 | public | a bad value shows a message on the right step, never a 4xx or 5xx |
| `startBookingAction` (existing server action, changed) | POST | `sessionTypeId`, `slotStart`, `timeZone`, `preferredName`, `email`, `phone`, `note`, `consentAge`, `consentTerms`, `consentVersion`, `holdToken` | redirect to `/booking/<joinToken>?pay=1`, or form errors, with the typed values | public | `INVALID_INPUT` (field errors), `SLOT_TAKEN`, `NOT_OPEN`, `RATE_LIMITED` (new), `HOLD_LIMIT` (new) |
| `startPaymentAction` (new server action) | POST | `joinToken` | the Razorpay order id and amount | public (the unguessable `joinToken` is the capability, as on the status page) | `NOT_PAYABLE` (not `HELD` or hold expired), `PAYMENT_UNAVAILABLE` |

`PAYMENT_UNAVAILABLE` no longer cancels the hold at once (AC-7); the hold ends on its own timer.

**Value sourcing** (every value each action produces, computes, or displays names where it comes from):
| Action | Value produced / displayed | Source |
|---|---|---|
| Step 3 render | the chosen time, its length and the zone | `slot` and `tz` from the address (validated by `parseStepTwoParams`, spec 0007), the session's `durationMinutes` from the validated `session` (spec 0006) |
| Step 3 render | the time shown in IST as well | the same `slot` instant formatted in `Asia/Kolkata` |
| Step 3 render | whether the time is still open | the same pure function and loaded data as step 2 (spec 0007), so a closed time falls back to step 2 |
| Step 3 render | the consent version carried in the form | `CONSENT_VERSION` read on the server, never imported into the browser (spec 0005) |
| Step 3 render | the hold token field | the `hold` address value, passed only if it parses as a token |
| Step 3 render after an error | the typed values | the action result of that one request |
| `startBookingAction` | the cleaned phone | `phone` input, cleaned by the one phone function (AC-2) |
| `startBookingAction` | the note length | Unicode characters of the trimmed `note` input |
| `startBookingAction` | the rate limit key | `x-real-ip`, else the first `x-forwarded-for` entry, IPv6 shortened to /64, keyed hash with the current HMAC key and a fixed label; `unknown` locally, a refusal on Vercel |
| `startBookingAction` | the hold caps | counts of `HELD` bookings with an unexpired hold, by `emailLookupHmac` and in total, from the database (limits 1 and 30 are constants in the booking module) |
| `startBookingAction` | whether `hold` is the visitor's own | the booking found by `joinToken`: `status`, `holdExpiresAt`, `sessionTypeId` and start compared with the form |
| Step 3 and step 2 render | which bookings count as busy | `loadAvailability` rows (now with `id`), minus the booking named by a valid own `hold` |
| `startBookingAction` | the length and price | the session type row, never the browser (spec 0006) |
| `startBookingAction` | `holdExpiresAt` | server `now` plus `holdLengthMinutes` from the settings row (spec 0007); an update in place keeps the stored value |
| `startBookingAction` | the encryption AAD | the booking id (new, or the one found through `holdToken`) plus the field name |
| `startPaymentAction` | the amount | `priceInPaise` and `gstRatePercent` on the booking row (the snapshot taken at hold time), through the one price function |
| `startPaymentAction` | the order id and idempotency key | Razorpay's response, and `order-<bookingId>` |
| Pay page | whether the hold is still alive | `status` and `holdExpiresAt` of the booking row with the server clock |
| Pay page | the "Change your details" link | `/book?step=details` plus the booking's `sessionTypeId` (now selected by the page), its start as `toISOString()` (the format `parseStepTwoParams` accepts), its `timeZone`, and `joinToken` as `hold` (none of these is personal data) |
| Pay page | what to show with no `Payment` row | the booking's `status` and `holdExpiresAt` with the server clock, and the result of `startPaymentAction` (AC-7) |

**Key invariants**:
- A booking never exists without its encrypted contact details and a recorded consent version (spec 0004), so the hold is created only at this submit.
- Every personal field is encrypted before it reaches the database, and no read on a public path selects `clientPhone` or `note`.
- The server validates every value; the browser's limits are only a convenience.
- At most one `Payment` row per booking in practice, by the unique `idempotencyKey` (`order-<bookingId>`, so that key format must never change), not by a unique `bookingId` (there is none), and a losing concurrent call re reads the winner.
- A resubmit never extends a hold and never creates a second active hold for the same visitor and time.
- The database exclusion constraint on `blockedRange` is the final authority for no double booking.
- The page and the action call the same availability function on the same loaded data.

**Security model**:
Public pages, no sign in. This step holds the most personal data in the product, so it is the main DPDP (India) scope: collect only what is asked for, say what is kept and for how long, store it encrypted per field, and erase on the stated timers. `joinToken` is a random capability (spec 0002), never derived from the booking id, and is the only handle on a hold. The `hold` address value reveals no personal data. The rate limit uses a keyed hash so a raw IP is never stored or logged. Sentry and logs follow the field names only rule. Step 3 sets no cookie and loads no third party script.

**Configuration required**:
- `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN`: the rate limit store. The Vercel Marketplace integration injects them as `KV_REST_API_URL` and `KV_REST_API_TOKEN`, so the env module accepts either pair and maps them in one place. Required when `VERCEL_ENV` is `preview` or `production` (a missing value fails loudly at boot through the one typed env module); absent locally and in CI, where the in memory limiter is used.

**Critical test scenarios** (each maps to an acceptance criterion in ## Requirements):
- Happy path: open step 3 from step 2, fill name and email, tick both boxes, submit, and land on the pay page with the time fixed, a `HELD` booking whose name and email are encrypted, and no `Payment` row, verifies **AC-1**, **AC-3**, **AC-4**, **AC-7**.
- Optional fields: add a phone with spaces and dashes and a 280 character note with an emoji, and see both stored encrypted and cleaned, verifies **AC-2**, **AC-4**.
- Validation: submit with empty fields, a bad email, a 281 character note, a bad phone and one box unticked, see each error, keep what was typed, with and without scripts, verifies **AC-2**, **AC-3**, **AC-9**, **AC-12**.
- Race and unopen time: submit a time that closed or was taken, see "just taken" with the link to step 2 and nothing written, verifies **AC-5**.
- Back and resubmit: go to the pay page, follow "Change your details" (step 3 and step 2 still show the visitor's own time open), change the name, submit, and see the same `joinToken`, the same expiry and no second booking; repeat after the hold expired and see a fresh hold; pick a different time and see the old hold cancelled and the new one created in one step; open the link for a paid booking and see its status page, verifies **AC-5**, **AC-6**.
- Pay bridge: call `startPaymentAction` twice for one hold and get one order and one `Payment` row; call it for an expired hold and get `NOT_PAYABLE`; refresh the pay page and see no new order, verifies **AC-7**.
- Abuse guards: the sixth valid submit in 10 minutes is refused with nothing written, and invalid submits do not count; a failing or slow limiter also refuses and logs an error; a second hold for the same email, or the 31st hold overall, is refused, verifies **AC-8**.
- Privacy: no personal value in the address, logs or Sentry events, `Cache-Control: no-store`, the privacy scan passes, verifies **AC-10**.

## Build plan

Ordered as Tracer Bullet slices (the project's approach): first a thin real thread that already works end to end, then each slice thickens one part. No migration is needed.

- [x] 1. **The thin thread: hold only, and the pay page creates the order.** Split order creation out of `startBooking` (hold, encrypted name and email, no Razorpay call), add `startPaymentAction` (read first, loser re reads) and the lazy order step in the checkout launcher with the pay page states, keep today's single consent box and the placeholder fields, and show the booking through to checkout, satisfies **AC-4**, **AC-5**, **AC-7**
- [x] 2. **Phone and note.** The one input schema (limits, the phone cleaning function, the note character count), encrypt both fields with the booking id as AAD, store nothing when empty, and unit test every edge, satisfies **AC-2**, **AC-4**
- [x] 3. **Two consent boxes and the copy.** Both boxes with their own errors, the new snippets (all Figma wording as draft copy), the consent version bump and history entry, word rule and guard checks, and the launch guard entry for the 7 day promise, satisfies **AC-3**, **AC-11**
- [x] 4. **The abuse guards.** The `RateLimiter` port, the Upstash and in memory implementations with the explicit timeout and reason check, the IP rules and keyed hash, the env entries and name mapping, the database hold caps, the fail closed messages and logs, and tests with fakes, satisfies **AC-8**, **AC-10**
- [x] 5. **Update in place.** The `hold` address value carried through step 2, `loadAvailability` selecting `id` and the own hold excluded, the conditional update, the cancel of a hold for a different time inside the transaction, the paid booking redirect, the "Change your details" link on the pay page, and the integration tests, satisfies **AC-5**, **AC-6**
- [x] 6. **The screen.** Build Figma frame `4:233` with design system parts: the shell, summary pill, fields, phone `<details>`, note with warning and live counter, two native consent boxes and footer button; a plain `<form action>` post with server rendered errors and kept values; scripts as polish; `no-store` and `Referrer-Policy` headers in `next.config.ts`, satisfies **AC-1**, **AC-9**, **AC-10**, **AC-12**
- [x] 7. **Proof.** Axe, Playwright with and without scripts (including back and resubmit), the privacy scan, the consent history guard, the Figma side by side compare, and the migration diff, satisfies **AC-10**, **AC-12**, **AC-13**

## Consequences

**Positive**:
- The hold, the encrypted details and the consent version are created together, so no booking exists without them and the pay step has nothing personal left to collect.
- Step 3 never talks to Razorpay, so a payment outage cannot lose the visitor's details or fail their submit, and the order is created only for someone who reached the pay page.
- A visitor can go back and fix a typo without losing their slot.
- The hold flood risk is closed where the hold is created.
- Works without scripts, with back, refresh and shared links, like steps 1 and 2.

**Negative / tradeoffs**:
- A new dependency and service (Upstash Redis) and two env vars to provision, for preview and production, plus two database counts on every submit for the hold caps.
- Failing closed means a Redis outage stops all bookings until it recovers (the engineer chose this over letting abuse through).
- The pay page, until item 12 builds the Figma step 4 screen, becomes a small server action plus a retry message, which item 12 will wrap rather than replace.
- Order creation moves, so spec 0004 AC-1 and the "payment unavailable cancels the hold at once" rule change: the hold now stays until it expires.
- The hold token appears in the step 3 address when editing, as it already does in the pay page address (a random capability, not personal data).
- IP based limiting can block several people behind one shared address (an office or a mobile network); 5 per 10 minutes is chosen to make that rare. The hold caps (1 per email, 30 in total) can refuse a real visitor on a very busy day or one who left a hold open and tries another time; both are first guesses.
- The email help text and the note warning make promises ("one reminder", "Deleted 7 days after your session") that later items must keep.

**Neutral**:
- Item 12 keeps the countdown, the Figma step 4 screen and the "Pay" button; the lazy order action is its starting point.
- The Figma frame is named "Minimal details" and calls for two consent boxes, which is why the consent version moves again.

## Follow-up

- [ ] Item 17 (retention jobs) must exist before launch: the note warning says "Deleted 7 days after your session". Add a check to the launch guard (spec 0005) that fails a live payments build until the job is registered, and tell `/scope` that item 28 depends on it.
- [ ] The scope rows for items 11 and 12 need rewording (owned by `/scope`): item 11 now takes the hold and stores the details, and item 12 now creates the order from the pay page and owns the countdown, the Figma step 4 screen and its Back link, which must carry the hold's `joinToken` as `hold`.
- [ ] Provision Upstash Redis and set `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` on the Vercel Preview (branch) and Production environments before the first preview of this build; the Upstash MCP is already recommended in `AGENTS.md`.
- [ ] Spec 0004 (AC-1, the order created at submit) and spec 0007 (the placeholder step 3) describe what this spec replaces; a short edit or `/sync` should note it.
- [ ] The Figma summary pill shows IST only; this spec adds the visitor's zone. Confirm with the designer, together with the desktop layout and the 44px day cells already open from specs 0006 and 0007.
- [ ] The email help text says "one reminder"; item 25 plans a 1 hour reminder and a 24 hour one for bookings made more than 2 days ahead. Reword one of them before launch.
- [ ] All step 3 copy, including the two consent labels, the note warning and the retention promise, is draft until legal review (spec 0005); decide whether the launch guard should also block on it (open from specs 0006 and 0007).
- [ ] The rate limit numbers (5 per 10 minutes), the 1 second Upstash timeout and the hold caps (1 per email, 30 in total) are first guesses; review them with real traffic after launch.
- [ ] The cross check noted that failing closed stops all bookings during an Upstash outage; the database hold cap now protects the calendar without Redis, so reconsider fail open for the rate limit once the cap has run in preview.
- [ ] Razorpay's order create does not enforce the idempotency key (the adapter only writes it into the order notes), so orphan orders are possible; add a cleanup or a reconciliation note to item 12.
- [ ] Known gap in **AC-9**: without scripts, a failed post does not show its errors or the kept values. On Next 16.4.6 a server action's result is not rendered into the page HTML when the page is rendered per request (a static page does it); the e2e check for it is `test.fixme` in `e2e/book-step-three.spec.ts`. A valid post without scripts still reaches the pay page. To close it, post to a static page by giving `useActionState` a `permalink` and have that page render the form from the action's result, or retest after a Next upgrade.
- [ ] AC-5 wording (owned by `/architect`): the build leaves the visitor's editable own hold out of availability for any time and session, on step 2, step 3 and the action (the review found the "same session and start" rule left a nearby time looking taken). Reword AC-5 to say so.
- [ ] AC-7 is met by a `noscript` message on the pay page, which now renders as one document (`instant = false`) instead of a "Loading…" fallback.
- [ ] Open at close out (2026-12-29): the inline "service terms" and "privacy notice" links in the second consent label are 38px and 17px tall, under the 44px target of AC-12; decide whether inline links in a sentence are exempt (WCAG 2.2 target size has an inline exception) or get padding. Not run at close out: the Figma compare at 375px, a real screen reader pass, opening the pay page twice against real Razorpay test keys, and the Upstash removal check on a scratch preview.
- [ ] Confirm during build that the Next.js docs in `node_modules/next/dist/docs/` agree with how server actions, `headers()` and progressive enhancement are used here (`AGENTS.md` warns this version differs from older ones).

## References

**Project sources**:
- `AGENTS.md`: the folder by feature rule, typed errors across provider boundaries, one typed env module, named exports, WCAG 2.2 AA, Tracer Bullet.
- Spec 0002 (the encrypted envelope and AAD, the independent erasure of contact details and note), spec 0004 (a booking never exists without contact details), spec 0005 (the consent path and version guard), spec 0006 (the address as state, no scripts), spec 0007 (the single hold at step 3, the pure availability function, the follow ups for items 11 and 12).
- The installed `upstash-ratelimit-js`, `shadcn`, `tailwind-design-system`, `vercel-react-best-practices`, `prisma-client-api` and `playwright-cli` skills.
- The existing code: `src/booking/start-booking.ts`, `src/booking/booking-form.tsx`, `src/shared/encryption.ts`, `src/app/booking/[joinToken]/page.tsx`.

**Practices & standards**:
- Idempotency keys for money operations.
- Data minimisation and per field encryption (India's DPDP Act).
- Progressive enhancement: a plain form post first, scripts as polish.
- Rate limiting at the point of resource creation, with a keyed hash instead of a raw identifier.
- A capability token (an unguessable value) as the handle on an anonymous resource.
