# Review, feat/core-booking-thread, 2026-11-24

**Reviewed by**: claude-opus-5-5 (author on a different model)
**Scope**: 51 code files (55 including docs), branch vs main
**Verdict**: Blocked

## Summary
This branch builds the spec 0004 tracer thread: `/book` with a pure slot generator, a single-insert encrypted hold, a Razorpay order, a signed and deduplicated webhook that confirms or refunds under a `Payment` row lock, an Inngest function for the calendar event and email, a status page, and dev scripts. Overall the work is careful. Adapters return typed results, the `processedAt` retry gate works as designed, and the real-Postgres integration suite is strong. The headline problem is a race in the confirm branch. A paid booking can lose its slot to a concurrent hold, and the payment is then marked captured but never refunded. A second money-path gap is the refund key, which is per `Payment` row instead of per captured payment, so some second captures are never refunded. The remaining findings are about error classification and hardening the scripts.

## Blockers

### 🔴 A capture that loses the race with a lazy expiry keeps the money with no booking and no refund, `src/payments/handle-razorpay-webhook.ts:120-133`
**Problem**: `decide` locks only the `Payment` row and then reads the booking as `HELD`. It does not lock the booking. `createBookingHold` runs in another transaction and sets stale overlapping `HELD` rows to `EXPIRED` (`src/shared/booking.ts`, `expireStaleOverlappingHolds`). That transaction never touches `Payment`, so the webhook's lock does not serialise against it. If it commits between the webhook's read and its `updateMany ... WHERE status = 'HELD'`, the update matches 0 rows. Postgres re-checks the WHERE clause after the blocking writer commits under READ COMMITTED. The code has already written `Payment.status = CAPTURED` with the `razorpayPaymentId`. It then returns `{ kind: "DONE" }`, and the handler sets `processedAt`. The outcome:
- The visitor has been charged.
- The slot belongs to someone else.
- No `Refund` row exists.
- The event is marked processed.

A later `order.paid` for the same payment does not fix it. It takes branch (a) because the payment id matches, finds no refund row, and also returns `DONE`.

**Why it matters**: This is the exact window the design invites. The checkout `timeout` equals the remaining hold, so a payment can finish at the last second, and webhook lag lands it after `holdExpiresAt`. The race is rare, but each occurrence silently keeps a client's money. Nothing reconciles it.

**Suggested fix**: In the same transaction, lock the booking row as well as the payment row (`SELECT ... FROM "Booking" WHERE id = ... FOR UPDATE`) before reading its status. Then the expiry `UPDATE` either runs entirely before the read, so the refund path is taken, or blocks until the confirm commits, and the hold transaction then fails serialisation, retries and gets `SLOT_TAKEN`. Also treat `confirmed.count === 0` as "go to the refund path", never as `DONE`. Add an integration test that expires the booking between the read and the update, for example by expiring it before calling `decide` while the payment is still uncaptured. The test should assert that a refund row exists.

## Major

### 🟠 The refund key is per Payment row, so a second captured payment can be skipped or the wrong payment refunded, `src/payments/handle-razorpay-webhook.ts:142-156`, `:178-182`
**Problem**: Every refund uses `refund-<Payment.id>`. `runRefund` refunds `capture.paymentId` from the current delivery, not a payment id stored on the `Refund` row. Two cases go wrong:
- **(1) A second payment is never refunded.** Take an `EXPIRED` booking, or one `CONFIRMED` by `pay_A`, that receives two late captures, `pay_B` and then `pay_C`. When `pay_C` arrives, the existing `PROCESSED` row for that key makes it return `DONE`, so `pay_C` is never refunded.
- **(2) The wrong payment is refunded.** On an `EXPIRED` booking, `pay_A`'s refund is left `PENDING` after a retryable failure. Then `pay_B` arrives. `runRefund` refunds `pay_B` with the shared key and marks the row done. The refund for `pay_A` is never issued.

**Why it matters**: The spec handles multiple captures on one Order explicitly, which is the reason for the "CONFIRMED by a different payment id" branch. Today, only the first extra capture is handled correctly. The spec itself fixes the key as `refund-<Payment.id>`, so this is a spec gap that the code inherits.

**Suggested fix**: Make the refund idempotency unique per captured Razorpay payment, for example `refund-<Payment.id>-<razorpayPaymentId>`. Store the target Razorpay payment id on the `Refund` row, using the existing notes or metadata if no column exists, and have `runRefund` refund that stored id instead of `capture.paymentId`. Add a third-capture test. Update spec 0004 AC-9 to match.

## Minor

### 🟡 The calendar step can still fail the whole function, so the email is never sent, `src/booking/confirmed-function.ts:34-44`, `src/booking/confirm-flow.ts:54-68`
**Problem**: Only `RETRY` results are turned into throws. However, `findUniqueOrThrow`, `readRange` (which throws `"Booking not found"`), `decryptField`, the Prisma updates, and `markNeedsReconnect` inside the adapter can all throw. A throw on the last attempt fails the Inngest run before the email step. AC-11 says the last attempt is terminal and the email still goes. In the same way, an email step that is still `RETRY` on its last attempt fails the run and leaves `EmailLog` `QUEUED`. No `onFailure` handler records this.
**Why it matters**: A paid client can get neither a calendar event nor an email, and nothing marks it.
**Suggested fix**: Wrap the calendar step body so that any unexpected error on the last attempt calls `recordFailure`. Add an `onFailure` handler that marks `EmailLog` `FAILED` and logs the booking id.

### 🟡 Google rate-limit 403s are classified as terminal, `src/shared/calendar/google.ts:196-203`, `src/shared/provider-error.ts:21-23`
**Problem**: `providerErrorFromStatus` treats every 403 as terminal. Google Calendar reports `rateLimitExceeded`, `userRateLimitExceeded` and `quotaExceeded` as 403, and documents them as retry-with-backoff. `describe` does not read `response.data.error.errors[0].reason`.
**Why it matters**: A temporary throttle marks the booking `FAILED`, and the client's email goes out without a Meet link.
**Suggested fix**: In the Google adapter, map a 403 with one of those reasons to `RETRYABLE`. Add a case to `google.test.ts`.

### 🟡 Resend's 409 `concurrent_idempotent_requests` is classified as terminal, `src/shared/email/resend.ts:39-47`
**Problem**: Every 409 becomes terminal, which marks the `EmailLog` row `FAILED`. Resend returns 409 both when an idempotency key is reused with a different payload (terminal) and when the same key is still in flight (retryable).
**Why it matters**: The in-flight case is unlikely with Inngest step semantics, but a wrongly terminal result means no confirmation email.
**Suggested fix**: Classify by `error.name`: retry `concurrent_idempotent_requests` and keep `invalid_idempotent_request` terminal.

### 🟡 The refund provider call runs inside a DB transaction that holds the Payment lock, with no HTTP timeout, `src/payments/handle-razorpay-webhook.ts:170-229`
**Problem**: `runRefund` makes two Razorpay HTTP calls (list, then refund) inside `$transaction` with a 20 s timeout. The Razorpay SDK sets no request timeout.
**Why it matters**: A slow Razorpay call holds a pooled connection and the row lock. If it passes 20 s, Prisma rolls back after the refund may already exist. The list-before-refund check recovers correctly on redelivery, but only if one comes, and the handler answers 500 only through the generic catch.
**Suggested fix**: Give the Razorpay client an explicit timeout below the transaction timeout. Alternatively, claim the refund row in a short transaction, make the call outside it, and record the result in a second one. The list-before-refund check already makes that safe.

### 🟡 A `PENDING` refund is never reconciled, `src/payments/handle-razorpay-webhook.ts:206-213`
**Problem**: When Razorpay returns `pending`, the row stays `PENDING` with `processedAt` null, and the delivery is marked processed. Nothing handles `refund.processed` or `refund.failed`, and no job polls.
**Why it matters**: Live-mode refunds are often `pending` at first, so these rows never reach a final state, and a refund that later fails goes unnoticed.
**Suggested fix**: Record this as a spec follow-up: either subscribe to `refund.processed` and `refund.failed`, or add a reconciliation job.

### 🟡 No audit row is written for a terminally failed refund, `src/payments/handle-razorpay-webhook.ts:192-204`
**Problem**: The `AuditLog` row is written only on success. AC-9 reads as "recorded PROCESSED or FAILED and an AuditLog row is written". A `FAILED` refund is the case a human most needs to see.
**Suggested fix**: Also write an audit row on the terminal path, with an action or metadata that says it failed.

### 🟡 A late payment's status copy promises a refund that will not happen, `src/app/booking/[joinToken]/page.tsx:129-133`
**Problem**: `HOLD_ENDED` is a `HELD` booking past `holdExpiresAt`. By design, such a booking is still confirmed if a payment arrives and nobody has taken the slot. The page nevertheless says "If you paid, we will refund you automatically." The spec text is only "This hold has ended".
**Suggested fix**: Change the copy to something like "If you already paid, this page will update". Alternatively, drop the refund promise for `HOLD_ENDED`.

### 🟡 The hidden time zone resets to IST after a failed submit, `src/booking/booking-form.tsx:22-29`, `:75-80`
**Problem**: React 19 resets uncontrolled fields after a `<form action>` completes. After a "slot taken" or validation error, the hidden `timeZone` input returns to its `defaultValue` `Asia/Kolkata`. The `useEffect` runs only on mount and does not set it again. The name and email the visitor typed are also cleared.
**Why it matters**: A visitor outside India who retries after "slot taken" gets their booking, and later their email, in the wrong client time zone.
**Suggested fix**: Pass the zone as the hidden input's `defaultValue` from state set on mount, or set it in a submit handler. Also consider returning the submitted values in `BookingFormState` so the inputs keep them.

### 🟡 A failure after the order is created leaves a held slot that cannot be paid, `src/booking/start-booking.ts:164-172`
**Problem**: If `payment.create` throws after the Razorpay order exists, the booking stays `HELD` with no `Payment` row. The status page shows "Waiting for payment" with no button, because `orderId` is undefined, and the slot stays blocked for the full hold time. The cancel-on-order-failure step `db.booking.update` is similarly unguarded.
**Suggested fix**: Wrap the post-order write. On failure, cancel the hold the same way the order-failure path does and return `PAYMENT_UNAVAILABLE`.

### 🟡 The `simulate-payment` guard is only a hostname check and allows any ngrok tunnel, `scripts/simulate-payment.ts:16`, `:26-28`
**Problem**: The script forges a valid signature with whatever `RAZORPAY_WEBHOOK_SECRET` is in `.env.local`. Its only guard is the target hostname. Any `*.ngrok-free.app` host passes, including a tunnel that fronts a deployed preview or production app. It also never checks that the secrets are test-mode ones. The webhook secret is the real protection, so this is a footgun rather than a hole. It becomes a hole if `.env.local` ever holds a deployed environment's webhook secret.
**Suggested fix**: Also refuse unless `RAZORPAY_KEY_ID` starts with `rzp_test_` and the `DATABASE_URL` host is local or explicitly allowlisted. Require an opt-in flag for ngrok. Document that each deployed environment must use its own webhook secret, never shared with `.env.local`.

### 🟡 The preview e2e cancels every booking in whatever database `DIRECT_URL` points to, `e2e-preview/booking.spec.ts:30-36`
**Problem**: The test runs an unconditional `UPDATE "Booking" SET status = 'CANCELLED' WHERE status IN ('HELD','CONFIRMED')`. Nothing checks that the database is the preview branch.
**Why it matters**: If the `PREVIEW_DIRECT_URL` secret is pointed at production by mistake, every real booking is cancelled.
**Suggested fix**: Guard it before the update. For example, require the DB host or Neon branch id to match an expected preview value, or check that `PREVIEW_URL` is not the production host.

## Nits
- ⚪ `src/booking/checkout-launcher.tsx:63`: the comment says Razorpay requires a timeout of at least 60 s, but the code passes any positive `secondsLeft`. Either clamp the value or remove the claim.
- ⚪ `src/booking/confirmed-function.ts:32`: `String((event.data as { bookingId: string }).bookingId)` is an unchecked cast. Type the event schema on the Inngest client, or validate it with zod.
- ⚪ `scripts/google-connect.ts:12`: loads `.env.local` relative to the cwd, while the other scripts use `join(__dirname, "../.env.local")`.
- ⚪ `scripts/google-connect.ts:53-59`: the OAuth URL has no `state` parameter, and the loopback server accepts the first request of any kind. This is low risk on localhost, but `state` is cheap to add.
- ⚪ `scripts/privacy-scan.ts:28`: matching against `row_to_json(t)::text` misses needles containing characters that JSON escapes (`"`, `\`, control characters). This is fine for the fixed test names.
- ⚪ `e2e-preview/booking.spec.ts:41-43`, `:100`: `slotLabel` is captured but only checked to be non-empty. The second attempt picks `.first()` again instead of the captured slot.
- ⚪ `src/shared/calendar/google.ts:152`: `markNeedsReconnect` can throw a DB error across the provider boundary. Wrap it so the adapter still returns a `Result`.

## Strengths
- The webhook ordering is right. It verifies the signature first, then dedups on the event id, gates on `processedAt`, takes the `Payment` row lock, and sets `processedAt` last. The constant-time signature check is total and never throws.
- Refund safety is layered: the `PENDING` row is inserted before the call, Razorpay's refunds are listed before a second refund, and the audit write is idempotent.
- The adapters return typed `Result` values with consistent retryable and terminal classification, which keeps the Inngest steps clean and testable with injected fakes.
- The privacy work is solid. The Inngest payload is the booking id only, webhook payloads are redacted, the logger redacts by key token, the status page never selects name or email, and the e2e run finishes with a whole-database plaintext scan.
- The integration suite runs on real Postgres and covers simultaneous duplicate delivery, re-runs after a crash, retryable refunds, second captures and amount mismatches.

## Test coverage
Coverage is good for what was built: the webhook branches, the confirm flow with stubbed adapters, adapter classification, the slots, the view mapping, the env module and the logger. The untested paths match the findings above:
- the expiry-versus-confirm race (the blocker)
- a third or later capture, and a `PENDING` refund followed by a different payment id
- a Google 403 rate limit
- a Resend 409 in-flight error
- unexpected throws in the calendar step on the last attempt
- the form time zone after a failed submit
- the post-order `Payment` write failing
