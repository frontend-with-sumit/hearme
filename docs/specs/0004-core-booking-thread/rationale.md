# 0004. Core booking thread: rationale

The decision record for [index.md](index.md). The build does not read this file.

## Context

HearMe has its foundation: the stack (spec 0001), the data model with the no double booking constraint and the encryption envelope (spec 0002), and the design system (spec 0003). It has no booking behaviour yet, and none of the four providers (Razorpay, Inngest, Resend, Google) is installed or wired. Everything after this depends on those providers behaving as assumed, so the largest risk in the whole product is still untested: a payment turning a held slot into a confirmed booking exactly once, followed by a calendar event and an email.

The project builds by Tracer Bullet, so the first slice has to be one real booking through every layer, narrow but not faked. The scope's done criteria add three hard requirements: the confirmation happens only on a verified, deduplicated webhook; a second attempt at the same slot is rejected by the database; and all of it runs on a deployed preview. The product handles real payments and personal data under India's DPDP Act, so even a test grade thread has to be privacy correct from the first booking.

Several decisions belong to later items and must not leak in: slot rules (item 10), the details form and consent wording (items 6 and 11), the hold countdown and cleanup job (item 12), the confirmed screen (item 14), calendar hardening (item 13) and the admin Google connect flow (item 26). Without a decision here, those items would each start by discovering how the providers actually fit together.

Two gaps in the earlier specs surfaced while reading the code. Spec 0001 says a new hold expires stale overlapping holds first, but `createBookingHold` does not do that, so an abandoned hold would block its slot forever without a cleanup job. And spec 0002 says a redelivered webhook is never reprocessed, which would lose the calendar event and email if the app crashed after confirming but before sending the Inngest event.

## Options considered

### Option 1: One real thread, thin at every layer (chosen)

Build the whole pipe with the smallest honest version of each layer: a throwaway slot generator, one form page, Razorpay Standard Checkout, a verified webhook that confirms, an Inngest function for the calendar event and email, a small status page, and a stable preview to prove it.

**Pros**:
- Proves every provider integration once, early, on a real deployment.
- Later slices only replace thin pieces (slots, form, screens), never the integration spine.
- Needs no migration, so it also validates spec 0002 by use.

**Cons**:
- Several pieces are deliberately throwaway and will be rewritten.
- Needs four provider accounts and about seven new secrets before the first line works.

### Option 2: Fake the providers first, wire them in Slice 2 and 3

Build the booking flow against stubbed payment, calendar and email adapters, then replace each with the real one in later slices.

**Pros**:
- No provider accounts needed to start; fast local development and simple tests.

**Cons**:
- Breaks the scope's "nothing faked" intent and delays the riskiest learning (webhook behaviour, Meet link creation, Resend delivery) until the pages already depend on assumptions.
- Stubs drift from real behaviour, so the later swap becomes a rewrite.

### Option 3: Payment first, integrations later

Build slot, details and a real Razorpay webhook now, and leave the calendar event and email for Slice 3.

**Pros**:
- Smaller first slice; Google OAuth and Resend setup wait.

**Cons**:
- The thread would not match the scope's done criteria (event, Meet link and email must arrive), and the Inngest hand off, the most failure prone seam, would stay unproven.
- "Walking skeleton" would stop at the database and Razorpay, leaving the other two providers unproven until Slice 3.

## Rationale

Option 1 is the only one that matches both the Tracer Bullet approach and the scope's done criteria. The product's risk is in the seams between providers, not in the screens, so the first slice should prove the seams on real accounts and let the screens stay plain.

The specific calls, with the force behind each:

- **Slot source: a pure generator** (runner up: read `AvailabilitySettings`). Reading the settings would start building item 10 inside the tracer. A function that returns tomorrow onward at two fixed times is deleted cleanly later and needs no data cleanup.
- **Hold expiry: database path only** (runner up: an Inngest expiry job). Spec 0001 already decided that expiry must never depend on a job's timing. Making the next overlapping hold clear stale ones in its own transaction keeps the no double booking guarantee and defers the job and countdown to item 12. This needed a fix to `createBookingHold`, which is why it is task 2.
- **Confirming an expired but unclaimed hold.** A `HELD` row past its expiry that nobody has overlapped still owns its slot, so confirming it hurts no one. Only `EXPIRED` and `CANCELLED` bookings are refunded. This keeps the state machine from spec 0002 intact (terminal states stay terminal) and avoids refunding a client for a slot that was still free.
- **Status page that refreshes** (runner up: email only). The webhook race is the thing most worth seeing on a preview; a page that goes from processing to confirmed shows it, and it doubles as the place to reopen checkout on the same Order.
- **Real encryption envelope from the first booking** (runner up: plaintext until item 11). Writing real names and emails in plaintext "for now" tends to survive into later slices, and the helper already exists.
- **Standard Checkout modal on a server created Order** (runner up: Payment Link). The Order maps directly to the `Payment` table and the `payment.captured` webhook in spec 0002; Payment Links add a second object type that does not.
- **One off Google CLI for the refresh token** (runner ups: build the OAuth route now, or a service account). A public OAuth route would drag admin auth (item 18) into the tracer. A service account cannot create a Meet link without domain wide delegation and does not match the `GoogleConnection` model already built. The CLI gives a real token and the real adapter with none of the admin screens.
- **Resend test sender** (runner up: verify the real domain). DNS belongs to launch readiness (item 28); the test sender proves the send path.
- **Stable Vercel branch alias** (runner up: per PR URLs). Razorpay and Inngest each want one stable webhook URL; per PR previews would need re registering both on every PR.
- **Lost event gap closed by a `processedAt` gate** (runners up: an outbox table, or a cron sweep). It needs no new table and no second job type, and it works because every step is idempotent: unique keys, a `WHERE status = 'HELD'` guard, and a deterministic Inngest event id. It refines spec 0002 AC-5 instead of contradicting its intent (never apply a payment twice). The cron sweep is still worth building in item 13 as reconciliation.
- **Automatic refund on a late payment** (runner up: log and alert only). Spec 0001 already decided it, and a paid but unbooked client is the worst outcome in a product about trust. It is one extra branch in a handler that already exists.
- **Rate limiting deferred to item 12** (runner up: add Upstash now). This goes against my usual rule that every public endpoint is limited from day one. Here only seeded slots, Razorpay test mode and a protected preview are exposed, so the abuse cost is nil, and wiring Upstash once with the real hold countdown avoids setting it up twice. It is recorded as a tradeoff and a Follow up so it cannot be forgotten.
- **Automated proof: Playwright through the real Razorpay checkout.** You chose this over my recommendation (Vitest with signed synthetic webhooks plus one manual run). It is the most faithful proof and exercises the real Razorpay, Inngest, Google and Resend path in one run. The price is real secrets in CI, Razorpay's own pages, and some flakiness. I kept it, scoped to the preview branch with retries so it never blocks unrelated work, and added a thin Vitest suite for what a real checkout cannot produce: a duplicate delivery, an unprocessed redelivery, a bad signature, and a late payment. Both are in the plan.
- **No customer prefill in checkout** (data minimisation). Razorpay collects its own contact details, so HearMe sends only the booking id in the receipt.
- **Preferred name in the calendar event title.** Spec 0001's residency map already accepts this and names it in the privacy notice. No attendee is added.

## Premise check

No premise problems. The scope is narrow, the stack decisions are made, and the build approach fits. One assumption without its own spec: the consent wording (item 6) does not exist yet, so the thread uses a constant placeholder `consentVersion` and stays test mode only until item 6 lands.

## References

**Project sources** (verifiable, in this repo):
- `AGENTS.md`: Tracer Bullet build approach, named adapters, typed env module, functional and immutable rules, named exports only
- Spec 0001 (stack and architecture): hostname routing exclusions, `WebhookEvent` dedup, Inngest ids only in payloads, adapter error shape, residency map, lazy stale hold expiry
- Spec 0002 (data model): entities, exclusion constraint, `createBookingHold` primitive, encryption envelope, unique keys, audit rules
- Spec 0003 (design system): primitives and accessibility rules for `/book` and the status page
- `src/shared/booking.ts`, `src/shared/encryption.ts`, `src/shared/env.ts`: what exists today (and the missing stale hold expiry)
- Installed skills: `razorpay-webhooks`, `inngest-setup`, `resend`, `gws-calendar`
- Scope item 5 and its done criteria in `docs/scope/scope.md`

**Practices & standards**:
- Tracer Bullet (walking skeleton) delivery
- Verify the signature on the raw body first, parse second, handle idempotently third (webhook handler sequence)
- Idempotency keys for money and communication operations
- Deterministic ids for external side effects (calendar event id, Inngest event id, Meet request id)
- Data minimisation: nothing personal in third party payloads
- PCI SAQ A scope reduction by using the provider's hosted checkout
