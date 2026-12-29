# Review, feat/booking-step-3-build, 2026-12-29

**Reviewed by**: Opus 5.5 (author on Sonnet 5.5)
**Scope**: 67 files, branch vs main (merge base 6f94e53, PR #10)
**Verdict**: Changes requested

## Summary
The branch builds step 3 of the booking flow to spec 0008: one details schema, a hold only submit with every field encrypted under its own AAD, update in place with a conditional UPDATE, a cancel of the old hold inside the serializable insert transaction, a lazy order step on the pay page with a loser re read, an Upstash rate limiter behind a port that fails closed, and database hold caps. The core is careful and well tested. Two things disagree with the spec: the page and the action decide differently which own hold to leave out of availability, so a visitor who moves to a nearby time is told their time was taken by their own hold, and the pay page has no message for a visitor without scripts (AC-7), the snippet for it exists but is never rendered.

## Major

### 🟠 Step 2 offers a nearby time that step 3 then refuses because of the visitor's own hold, `src/app/book/page.tsx:115`
**Problem**: The page leaves the own hold out only when the address `slot` equals the hold's start (`ownHoldIdFor`, `src/booking/own-hold.ts:106`). On step 2 the Back link carries `slot` equal to the hold's start, so the hold is left out of the whole render and every time that overlaps it is shown as open. When the visitor picks one of those, say 5:00 next to their 4:30 hold, step 3 gets `slot=5:00&hold=…`, `ownHoldIdFor` returns undefined because the start differs, the own hold blocks 5:00, and the page falls back to step 2 with the "no longer available" alert. That fallback render now also counts the own hold, so the visitor's original 4:30 shows as taken too. The action does the opposite: `startBooking` leaves out any editable own hold whatever its time (`src/booking/start-booking.ts:241`) and cancels it before the insert, which is exactly the overlapping move AC-6 designs for ("so an overlapping old hold can never block the new one"). The page and the action no longer use the same input, which breaks the spec 0007 AC-8 invariant "the page and the action call the same availability function on the same loaded data", and the visitor can never reach the move the action supports.
**Why it matters**: A visitor who goes back to shift by half an hour sees a "just taken" style message caused by their own hold, then sees their own time taken as well. It reads as a broken calendar on the most sensitive step.
**Suggested fix**: Pick one rule and use it in all three places. The simplest is the action's rule: an editable own hold (any session, any start) is left out of availability on step 2, step 3 and the action, since a submit either updates it or cancels it first. Keep the same session and start check only for choosing update in place versus cancel and insert. Update AC-5's wording to match, and add a page test that holds 4:30, opens step 3 for an overlapping start with `hold`, and expects the form, not the step 2 alert.

### 🟠 Pay page has no "payment needs scripts" message (AC-7), `src/app/booking/[joinToken]/page.tsx:131`
**Problem**: AC-7 says "With scripts off, the page says payment needs scripts". `snippets.payNeedsScripts` is defined (`src/legal/content/snippets.ts:133`) but nothing renders it. Worse, the status content sits inside a `Suspense` boundary after `connection()`, so without scripts the streamed content is never swapped in and the visitor sees only "Loading…". The e2e no script test admits this ("the pay page itself needs scripts to show its content") and checks only the address.
**Why it matters**: Step 3 now works without scripts by design (AC-9), so a no script visitor is led to a page that shows nothing, with a live hold on their name and no way to learn why. This is an unmet acceptance criterion, not in the known gaps list.
**Suggested fix**: Render the pay page per request without a streamed boundary for the status card (as `/book` does with `instant = false`), or put a `<noscript>` with `payNeedsScripts` outside the `Suspense` boundary. Extend the no script e2e test to assert the message is visible.

## Minor

### 🟡 The overlapping move is not tested, so the cancel first ordering has no proof, `src/booking/start-booking.integration.test.ts:273`
**Problem**: "moves to another time" holds index 33, then asks `formAt(34)` for the next open time after that hold exists. The open list already excludes every start that overlaps the hold, so the new time never overlaps the old one. The test passes even if the cancel ran after the insert.
**Why it matters**: Cancel before insert inside the serializable transaction is the subtle part of AC-6, and the only thing the test would catch it on is not exercised.
**Suggested fix**: Pick the new start explicitly as the old start plus 30 minutes (one grid step, overlapping the blocked range) and assert a new HELD row plus the old one CANCELLED.

### 🟡 The total hold cap test passes whatever the count returns, `src/booking/start-booking.integration.test.ts:421`
**Problem**: With `total: 0`, `total >= 0` is always true, so the test would pass with a count query that matched nothing or the wrong rows.
**Suggested fix**: Seed a known number of live holds (and one expired, one cancelled) and set the cap to exactly that number, then to one more.

### 🟡 The email hold cap tells anyone whether an email has a live hold, `src/booking/actions.ts:77`
**Problem**: Submitting valid details with someone else's email returns "You already have a time on hold" only when that person has a live hold. That reveals, for a support service, that a named person is booking right now, and lets a third party lock a person out for a hold's length. The rate limit slows it to 5 tries per 10 minutes per address.
**Why it matters**: The spec chose this message, so it is not a defect against the contract, but the enumeration and lock out are not recorded in the spec's tradeoffs.
**Suggested fix**: Record it in spec 0008 Consequences, or use one neutral message for both caps.

### 🟡 A thrown `startPaymentAction` leaves the pay button stuck loading, `src/booking/checkout-launcher.tsx:76`
**Problem**: The action returns values for known failures, but a network failure or a server crash rejects the promise. Nothing catches it, `open` stays true, and the button keeps its loading state with no retry message.
**Suggested fix**: Catch the rejection and treat it like `PAYMENT_UNAVAILABLE` (clear `open`, set `failed`).

### 🟡 "Sentry gets it" (AC-8) is not met, `src/booking/start-booking.ts:136`
**Problem**: The limiter failure is logged with `log.error`, but Sentry is not installed in the project (no `@sentry` package or import), so nothing reaches Sentry. This is a project wide gap rather than new to this branch, but AC-8 states it as part of the criterion.
**Suggested fix**: Record it as a follow up on spec 0008 until the Sentry slice lands, so the AC is not ticked on a false basis.

### 🟡 A row save failure in `startPayment` loses the cause and the orphan order id, `src/booking/start-payment.ts:99`
**Problem**: The bare `catch` treats every insert failure as a possible lost race. When there is no winner it logs only "payment row not saved" with the booking id: no error name or code, and not the Razorpay order id that is now orphaned.
**Suggested fix**: Log the error name or Prisma code (no values) and the order id, as the winner branch already does.

### 🟡 Own hold exclusion on the step 2 render is not tested, `src/app/book/page.test.ts:245`
**Problem**: AC-13 asks for the own hold excluded on step 2, step 3 and the action. The action is covered, and step 3 is covered indirectly by the e2e "Change your details" run, but no test renders step 2 with a live `hold` and checks the own time is shown open. Only the paid case is tested at page level.
**Suggested fix**: Add a page test with an editable hold for the address's slot that expects the slot to be offered on step 2 and the form on step 3 (and, once the Major above is fixed, an overlapping start too).

## Nits
- ⚪ `src/shared/booking.ts:290`, update in place compares `holdExpiresAt` with the JS clock while `expireStaleOverlappingHolds` uses the database `now()`; AC-6 names `now()`. Harmless at small skew, but pick one clock for expiry decisions.
- ⚪ `src/booking/start-booking.ts:264`, if the own hold was confirmed between the check and the update, the fallback insert hits the exclusion constraint and says "just taken", which AC-6 says should never happen for a paid booking. A narrow race; re-classify on zero rows updated if cheap.
- ⚪ `src/shared/env.ts:96`, the URL and token are resolved separately, so an `UPSTASH_*` URL can pair with a `KV_*` token from a different store. Prefer whole pairs.
- ⚪ `src/components/ui/textarea.tsx:48`, the live counter counts the raw value, untrimmed, while the server trims and normalises through `details-input.ts`; the header there says they "can never disagree". Reuse `countCharacters(normalizeText(...))`.
- ⚪ `src/booking/booking-form.tsx:115`, a `slotStart` or `timeZone` field error (only by tampering) sets no alert because neither is in `FIELD_ORDER` nor checked by `hasProblem`, so the submit fails silently.
- ⚪ `src/shared/rate-limit/index.ts:10`, the doc comment sits above `let cached`, not above `getRateLimiter`, so editors attach it to the variable.
- ⚪ `src/booking/booking-form.tsx:123`, "Required" is screen reader only; AC-12 asks for required and optional "stated in words". Optional is visible, so this is a reading of the spec to confirm with design, not a WCAG failure.

## Strengths
- The Upstash wrapper is exactly right: the library's own timeout is turned off, the module races its own timer, and any unknown `reason` is treated as unavailable, with tests for a slow fake and the library's `success: true, reason: "timeout"` trap.
- Update in place is one conditional UPDATE matching status, expiry, session and start, keeps expiry, price and token, and falls through cleanly; the move case cancels inside the same serializable transaction, so a failed insert rolls the cancel back.
- `startPayment` reads before it writes and the loser re reads the winner by the unique idempotency key, with an integration test for concurrent callers.
- PII discipline is consistent: hold lookups select schedule columns only, logs carry booking ids and field names, the IP is a labelled keyed hash, and `no-store` plus `Referrer-Policy: strict-origin` are set in `next.config.ts` and checked by e2e.

## Test coverage
Strong overall. Unit tests cover the details schema edges, own hold parsing and classification, the limiter port (allowed, limited, slow, library timeout, thrown, unknown reason), the client key and /64 shortening, hold caps with a fake, and the action's mapping of every error. Postgres integration tests cover the hold with encrypted fields and no Payment row, update in place (same hold, removed phone and note, expired, unknown token, confirmed), the email cap with the own hold not counted, and repeated and concurrent `startPayment`. Gaps: the overlapping move, a meaningful total cap test, own hold exclusion on the step 2 render, the no script pay page, and a thrown payment action. The AC-9 no script error replay is a known, recorded gap (`test.fixme`).
