# Review, feat/booking-step-4-payment, 2026-12-30

**Reviewed by**: claude-opus-5-5 (author on sonnet)
**Scope**: 24 source/test files (plus spec docs as context), branch vs main (merge base 1e98263) and the untracked `src/booking/checkout-script.test.ts`
**Verdict**: Changes requested

## Summary
The change turns the waiting state of `/booking/<token>` into the Figma step 4 screen: a server-computed countdown, an order summary whose total is the order amount, a Pay button that loads Razorpay only on press, a 60/62 second cutoff, and a forward-only view machine. The pure pieces (`pay-window`, `order-summary`, `first-name`, `checkout-script`) are clean and well tested, and `startPayment` now locks the booking row before reusing or creating the order. Three things should be fixed before merge: production never uses the database clock the spec and the code comments promise, the "hold has ended" announcement is unmounted the moment it is set, and the client screen's press and refusal branches have no test.

## Major

### 🟠 Production still decides the cutoff by the server's own clock, not the database clock, `src/booking/actions.ts:98-102`
**Problem**: `startPaymentAction` still passes `now: () => new Date()` to `startPayment`. In `start-payment.ts:71-74`, when `deps.now` is set, `remainingMs` comes from `holdExpiresAt - deps.now()`, and the `clock_timestamp()` value read under the lock is ignored. So the database clock path only runs in the unit test "reads the time left from the database clock when no test clock is given". The comment on `StartPaymentDeps.now` says "In production leave it out".
**Why it matters**: AC-3/AC-4 and the invariant "A hold ends only by the database clock; the server number sets the Razorpay `timeout`" are not met. The `PAY_CUTOFF` refusal and the `secondsLeft` sent to Razorpay depend on the Vercel function's clock, while the page's view uses Postgres `now()`. If the two clocks drift, the page and the action can disagree near the 60s cutoff, and the Razorpay timeout can outlast the real hold. The drift is usually small, but this is the exact case the spec designed out.
**Suggested fix**: Drop `now` from the production call in `actions.ts`, so only tests use the seam. Add an `actions.test.ts` assertion that `startPayment` is called without `now`.

### 🟠 The "hold has ended" announcement is never heard, `src/booking/pay-screen.tsx:212-219` (live region at :261)
**Problem**: When the count crosses zero, the tick sets `announcement = "ENDED"` and `phase = "ENDED"` in the same update. The `ENDED` branch returns `endedView` plus `StatusRefresher` and unmounts the `<p role="status">` that would carry "The hold has ended.". The ended view's own `Alert` (role="status") is inserted together with its text, and screen readers often don't announce a live region that arrives already filled.
**Why it matters**: AC-12 requires a polite announcement when the hold ends (WCAG 4.1.3 Status Messages). A screen reader user sees the Pay button vanish with no explanation, at the moment it matters most.
**Suggested fix**: Keep one persistent polite live region outside the phase switch, for example rendered above both branches, so it is still mounted when `ENDED` is announced. Cover it with a component test.

### 🟠 The client screen's branching logic is untested at unit level; AC-8 has no test at all, `src/booking/pay-screen.tsx:158-210`
**Problem**: There is no `pay-screen.test.tsx`. The e2e spec covers the happy press, double press, failure then dismiss, script failure and the cutoff swap. Several paths have no test anywhere:
- a rejected `startPaymentAction` recovering (AC-8, listed in AC-14);
- a `PAY_CUTOFF` refusal on press moving the phase to closed and not showing the retry message;
- `NOT_PAYABLE` showing retry and refreshing;
- a success after failures dropping the failure message;
- a fresh server number never moving the phase back;
- the announcement wiring (AC-12);
- a skewed browser clock not changing the timer (AC-3 test scenario).

`pay-privacy.test.ts` checks the name rule by grepping source text, not by rendering.
**Why it matters**: This is error handling and state-machine logic. The rubric treats untested branching logic as Major, and the spec's AC-14 names most of these cases.
**Suggested fix**: Add a Vitest browser or jsdom test of `PayScreen` with a fake `loadCheckoutScript` and a fake `startPaymentAction` (resolve ok, resolve `PAY_CUTOFF`, reject), using fake timers and a stubbed `performance.now`.

## Minor

### 🟡 A refresh can repeat an announcement, `src/booking/pay-screen.tsx:110-119`
**Problem**: `take()` sets `lastRaw` to the server's number. A refreshed number is aged by the round trip, so it is often slightly higher than the browser's count. If it lands just after the count crossed 120s or 60s, the next tick crosses the same moment again and announces it a second time.
**Why it matters**: AC-12 says each moment is announced only once, when crossed.
**Suggested fix**: Keep a ref of moments already announced, and announce only the ones not yet in it.

### 🟡 The cutoff is announced twice, and live regions are nested, `src/booking/pay-screen.tsx:261-287`
**Problem**: The closed `Alert` appears at 62s inside a `role="status"` wrapper, so "There isn't enough time left to pay safely." is announced. Then at 60s the sr-only region announces `payAnnounceCutoff`, which contains the same sentence. `Alert` itself carries `role="status"`, so the live regions are nested.
**Why it matters**: AC-12 limits time announcements to three, and nested live regions announce inconsistently across screen readers.
**Suggested fix**: Choose one channel for the cutoff, and drop the wrapper's role or the inner one.

### 🟡 The booking row lock is held during the Razorpay HTTP call, `src/booking/start-payment.ts:107-111`
**Problem**: `payments.createOrder` runs inside the interactive transaction while `FOR UPDATE` holds the Booking row. The Razorpay SDK call has no timeout of its own, and the transaction timeout is 15s.
**Why it matters**: A slow Razorpay call blocks the webhook's `SELECT ... FROM "Booking" FOR UPDATE` (`handle-razorpay-webhook.ts:91`) and holds a pooled connection. If the call passes 15s, Prisma aborts the transaction after Razorpay has already created the order, leaving an orphan order with no row. A retry then creates a second order. The spec requires the lock, so the design is accepted, but the exposure should be bounded.
**Suggested fix**: Put an explicit timeout on `createOrder` that is shorter than `TRANSACTION_TIMEOUT_MS`, for example an AbortSignal or `Promise.race`, and log the orphan case by order id.

### 🟡 The e2e seed writes to whatever database `.env.production.local` names, `e2e/seed.ts:9-11`
**Problem**: The helper loads `.env.production.local` first and runs raw `UPDATE "Booking"` statements. That file exists locally and points at a different Neon endpoint than `.env.development.local`. This matches what `pnpm start` reads, so the helper and the app agree. But nothing stops a run against a production-like database.
**Why it matters**: `releaseHold` and `setHoldSecondsLeft` only touch tokens the test created, so the damage is limited, but e2e bookings and seed writes would land in that database.
**Suggested fix**: Refuse to run unless an explicit `E2E_DATABASE_OK=1` flag is set, or unless the host matches a known test or preview branch.

### 🟡 The refund line is silently empty when the policy does not parse, `src/app/booking/[joinToken]/page.tsx:353-358`
**Problem**: A failed `cancellationRulesSchema.safeParse` renders `""`. The screen then shows no refund statement and logs nothing.
**Suggested fix**: Log a warning with only the booking id, so the bad policy is noticed, or fail loudly.

### 🟡 Font sizes are raw values instead of type tokens, `src/app/booking/[joinToken]/page.tsx:224,228,402,408` and `src/booking/pay-screen.tsx:225,230,299`
**Problem**: The screen uses `text-[0.9375rem]`, `text-[2rem]`, `text-[1.625rem]` and `text-[0.8125rem]` instead of the type scale in `globals.css`/`design.md`. The project rule is that colours, spacing and type come from tokens.
**Suggested fix**: Map these sizes to existing tokens, or add tokens and list them in `design.md`.

### 🟡 `checkout-script.test.ts` is untracked, `src/booking/checkout-script.test.ts`
**Problem**: This file holds the script loader's tests (one tag for two presses, the 10s timeout, a retry after an error). It is not committed, so CI does not run it.
**Suggested fix**: Commit it with the branch.

## Nits
- ⚪ `src/app/booking/[joinToken]/page.tsx:325`: `WaitingView`'s prop `backHref` is renamed to `pickAnotherHref` on destructure. Name it `pickAnotherHref` at the call site too.
- ⚪ `src/booking/pay-screen.tsx:241`: With scripts on, the timer card is blank until hydration. Consider server-rendering the static "held until" text as the fallback.
- ⚪ `src/app/booking/[joinToken]/page.tsx:367-370`: The noscript HTML puts the snippet in unescaped and relies on a comment. Reuse the `escape` helper that `pay-screen.tsx` already has.
- ⚪ `src/booking/pay-screen.tsx:143-156`: The 30s resync never stops, unlike `StatusRefresher`'s give-up. A tab left open polls forever.

## Strengths
- `pay-window.ts` keeps all the timing rules as pure, separately tested functions of one number: forward-only phases, the round-up clock, and announcements limited to the latest moment crossed.
- `startPayment` locks the row before the payment lookup, has a distinct `PAY_CUTOFF` code, and is covered by integration tests against real Postgres, including concurrent callers and the exact 60s boundary.
- `checkout-script.ts` keeps a single load in flight, cleans up on failure, and has a 10s timeout.
- The money lines take the order amount when an order exists, so the total shown and the amount charged cannot diverge.
- The e2e suite uses a fake Razorpay plus a database-clock seed helper, which proves the real cutoff and the swap without a reload.

## Test coverage
Well covered: the pure rules (`pay-window`, `order-summary`, `first-name`, `booking-view`), the script loader, and `startPayment` in both unit and integration tests (cutoff, expiry, reuse, lock, provider down). The e2e spec covers arrival with no Razorpay load, double press, failure then retry, script failure, the cutoff and the swap at zero, first load inside the cutoff and past zero, axe in both themes, headers, and the no-script view.

Not covered:
- `PayScreen`'s handling of a rejected action (AC-8), a `PAY_CUTOFF` or `NOT_PAYABLE` refusal on press, and success after failure;
- announcement delivery in the DOM (AC-12), which is the bug above;
- the skewed-clock scenario (AC-3);
- a guard that changing a snippet without a new `CONSENT_VERSION` fails (AC-13), unless the existing history guard already covers it;
- a test that `startPaymentAction` uses the database clock, which is the bug above.
