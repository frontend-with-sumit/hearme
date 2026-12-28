# Review, feat/core-booking-thread, 2026-12-07

**Reviewed by**: claude-opus-5-5 (author on claude-sonnet-5-5)
**Scope**: 58 files (about 54 code and config, plus docs), feat/core-booking-thread vs main
**Verdict**: Changes requested

## Summary
This is a re-review after 401b4bb, which addressed the 2026-11-24 findings. The fixes hold:
- **Blocker fixed.** The confirming transaction now locks `Payment` and then `Booking`. I traced both interleavings against the SERIALIZABLE hold transaction:
  - If the expiry commits first, the webhook reads `EXPIRED` and refunds.
  - If the webhook locks first, the hold gets a 40001 error, retries, and hits 23P01, which reports `SLOT_TAKEN`.
  - Nothing else takes these two locks in the reverse order.
  - A concurrent test now covers the race.
- **Refund key fixed.** Refunds are keyed per Razorpay payment id, and `runRefund` refuses a row whose key does not match the current capture. Tests cover a third capture and the "pending refund, then another payment" case.
- **Other fixes.** Google throttling, Resend in-flight 409s, the last-attempt calendar throw, the post-order `Payment` write and the time zone reset are all fixed and tested.

What is left is smaller:
- The new terminal-refund-failure path (`FAILED` row plus audit row) has no test.
- The status page has two state and copy mismatches. One was introduced by the fix: `HOLD_ENDED` says "this page will update by itself" but never refreshes.
- A few promises and boundary gaps remain from last time.

## Major

### 🟠 The terminal refund failure path has no test, `src/payments/handle-razorpay-webhook.ts:197-231`
**Problem**: 401b4bb added a branch for a `TERMINAL` refund error. It sets the `Refund` row to `FAILED` with `failureReason` and `processedAt`, writes an `AuditLog` row with `outcome: "FAILED"`, and returns `true`, so the delivery is marked processed. No test reaches this branch. `grep FAILED|TERMINAL` over the webhook integration suite finds nothing. The retryable path is tested, and so is the adapter's classification, but this branch is not.
**Why it matters**: This branch is where a client's money is left unrefunded and a human is meant to notice. It is error handling on the money path, which is exactly where a silent regression costs most. Some examples:
- The audit write fails because `AuditLog` is append-only with UPDATE and DELETE revoked.
- The row is left `PENDING`.
- `processedAt` is set but nothing is recorded.
**Suggested fix**: Add an integration test with a fake `refund` that returns `{ kind: "TERMINAL" }` for an `EXPIRED` booking. Assert that the response is 200, the `Refund` row is `FAILED` with `processedAt` set, exactly one `AuditLog` row has `metadata.outcome = "FAILED"`, and a redelivery of the same event does not call `refund` again.

## Minor

### 🟡 `HOLD_ENDED` is final, so the page never refreshes, but the copy says it will, `src/booking/booking-view.ts:39`, `src/app/booking/[joinToken]/page.tsx:129-134`
**Problem**: The fix changed the `HOLD_ENDED` copy to "If you already paid, this page will update by itself". However, `deriveBookingView` returns `final: true` for that state, so `<StatusRefresher>` is not mounted (`page.tsx:165`). The page also shows "Not booked" and a "Choose another time" button (`notBooked` at `:76`).
**Why it matters**: This view is reached only when someone paid without the success callback firing, for example by UPI on another device, or after closing the modal right after paying. That visitor sees a static "not booked" page with a rebook button, never sees their confirmation land, and may pay a second time for another slot.
**Suggested fix**: Make `HOLD_ENDED` non-final (`final: false`) so it keeps polling for the 2 minute window. Alternatively, drop the "will update" sentence and say the visitor will get an email if the payment went through. Update `booking-view.test.ts` to match.

### 🟡 After 2 minutes, an unpaid visitor is told "we will email you", `src/booking/status-refresher.tsx:30-33`
**Problem**: `AWAITING_PAYMENT` is non-final, so the refresher runs, and after 120 s it shows "This is taking longer than usual. We will email you as soon as it is done." The message appears under the "Complete payment" button for a visitor who has not paid yet. Nothing will be emailed.
**Suggested fix**: Either show the give-up message only for `PROCESSING` and `CONFIRMED` (pass the state, or render the text from the page), or do not poll at all in `AWAITING_PAYMENT`. In that state, the visitor's own action (the checkout callback) moves the page forward.

### 🟡 An unexpected throw in the email step on the last attempt still leaves `EmailLog` `QUEUED` with no record, `src/booking/confirmed-function.ts:50-60`, `src/booking/confirm-flow.ts:159-200`
**Problem**: This was carried over from the last review and only half fixed. The calendar step now converts any last-attempt throw into a value. The email step converts only a `RETRYABLE` provider result. A throw from `findUniqueOrThrow`, `readRange`, `decryptField` or the `emailLog` writes on the final attempt fails the Inngest run. The row then stays `QUEUED` forever, and there is no `onFailure` handler.
**Why it matters**: A paid client may get no confirmation email, and the only trace is in Inngest's dashboard.
**Suggested fix**: Add an `onFailure` handler to `confirmBooking` that marks the `CONFIRMATION` `EmailLog` row `FAILED` and logs the booking id. Alternatively, wrap `emailStep` like `calendarStep`.

### 🟡 The email and status page promise a follow-up email that nothing sends, `src/booking/confirmation-email.ts:40`, `src/app/booking/[joinToken]/page.tsx:150`
**Problem**: When calendar sync is `FAILED`, the client is told "We will email it to you as soon as it is." No code path ever sends that email. Nothing alerts the listener beyond `log.error("calendar sync failed")`, and the `NEEDS_RECONNECT` state is never surfaced.
**Why it matters**: The confirmation email is the client's only record. In this case it promises something the system cannot deliver, and nobody is prompted to act. The spec (AC-11) asks only for the email "without a Meet link".
**Suggested fix**: Soften the copy to something like "We will send your video link before the session". Also record a spec follow-up for the admin alert and resend that makes the promise true (item 12 or 26).

### 🟡 The Google adapter can still throw across the provider boundary, `src/shared/calendar/google.ts:109`, `:138`
**Problem**: The `markNeedsReconnect` nit from last time is fixed. However, `db.googleConnection.findFirst()` and `deps.calendarFor(refreshToken)` both run outside any `try`. A database error or a client construction error escapes `createEvent` as a throw. AGENTS.md says never to throw across a provider boundary.
**Why it matters**: In practice `calendarStep`'s catch absorbs it on the last attempt, so the impact is low. Still, it breaks the one-error-pattern rule that the other three adapters keep.
**Suggested fix**: Wrap the connection read and client construction, and return a `RETRYABLE` `ProviderError` for a database failure.

## Nits
- ⚪ `src/payments/handle-razorpay-webhook.ts:213-226`: a terminally failed refund is audited as `action: "REFUND_ISSUED"` with `outcome: "FAILED"` in metadata. An admin filtering by action will read it as issued. Consider adding a `REFUND_FAILED` enum value in a later migration, or at least note this in spec 0002.
- ⚪ `src/payments/handle-razorpay-webhook.ts:100-112`: a captured amount mismatch keeps the money with only a `log.warn`. This matches spec AC-9, but an `AuditLog` row or an alert would make it findable. Today it is invisible apart from logs.
- ⚪ `src/shared/inngest.ts:17`: only `eventKey` is passed from the typed env. The serve handler's signing key is read by the SDK straight from `process.env`. Pass `signingKey: getEnv().inngestSigningKey` explicitly so the single env module stays the source.
- ⚪ `src/booking/start-booking.ts:152-155`: the cancel-on-order-failure `db.booking.update` is still unguarded, unlike the new post-order path at `:176-181`. A failure there throws out of the server action and leaves the slot held.
- ⚪ `src/payments/handle-razorpay-webhook.ts:26-27`: `WebhookRequest.signature` and `eventId` are typed `string | null`. The project rule is no `null`, so convert to `undefined` at the route edge (`route.ts`).
- ⚪ `src/booking/booking-form.tsx:52-68`: the time zone now survives a failed submit, but the name and email the visitor typed are still cleared by React 19's form reset after "slot taken".
- ⚪ `scripts/google-connect.ts:50-58`: there is still no OAuth `state` parameter, and the loopback server accepts the first request of any kind. This is low risk, but cheap to add.
- ⚪ `e2e-preview/booking.spec.ts:43-46`, `:100-101`: `slotLabel` is still only checked to be non-empty, and the second attempt picks `.first()` again instead of the captured slot.

## Already recorded as spec follow-ups (not re-raised)
- The refund call runs inside the lock-holding transaction with no Razorpay HTTP timeout (spec 0004, Follow-up).
- `PENDING` refunds are never reconciled (spec 0004, Follow-up).
- There is no rate limit on `startBooking` (spec 0004, Consequences and Follow-up).

## Strengths
- The race fix is correct and well reasoned:
  - The lock order (Payment, then Booking) is documented in code and in the spec invariants.
  - `confirmed.count === 0` now falls through to the refund path instead of `DONE`.
  - An 8-round concurrent test asserts the "confirmed XOR refunded" invariant against a real competing `createBookingHold`.
- The per-payment refund key and the key check in `runRefund` close both wrong-refund cases. The new tests check exact `(paymentId, key)` call sequences instead of only counts.
- The calendar step's last-attempt throw is now a recorded value. Google 403 throttle reasons and Resend `concurrent_idempotent_requests` are classified correctly, and each has a focused test.
- The script and e2e guards are now meaningful:
  - `simulate-payment` requires `rzp_test_` keys and an explicit `--tunnel` opt-in.
  - The preview cleanup refuses any database host other than `PREVIEW_DB_HOST`.

## Test coverage
Coverage is strong. The real-Postgres integration suites cover:
- double and simultaneous delivery
- re-runs after a crash
- late, second and third captures
- a pending refund followed by another payment
- the expiry-versus-confirm race
- amount mismatch
- redaction
- the post-order `Payment` write failure

Adapter unit tests cover the new classification cases. The gaps are:
- **Terminal refund failure.** The `FAILED` row, the audit row and no re-refund on redelivery are untested (Major above).
- **Email step on the last attempt.** An unexpected throw there is untested.
- **Status page states.** `booking-view.test.ts` asserts `HOLD_ENDED` is final, which encodes the copy mismatch above rather than catching it.
- **Order-failure cancel.** The cancel update failing is untested.
