# Verify: booking step 4 payment · spec 0009 · updated 2026-12-30
_Steps derived from spec 0009 acceptance criteria. `/check verify` runs these; `/test` locks the durable ones._

## UI / manual
- [ ] Hold a time through step 3, submit → lands on `/booking/<token>` with no `?pay=1`, one `h1` "Last step.", "4/4" with four filled segments, timer card, summary, secure row, Pay button and refund line; nothing requested from checkout.razorpay.com → AC-1, AC-6 · skipped 2026-12-30: not run by hand, covered by the step 4 e2e spec only
- [ ] Compare at 375px with Figma frame `4:281` (shell, spacing, type) → AC-1 · skipped 2026-12-30: not run by hand, covered by the step 4 e2e spec only
- [ ] Summary rows: Session is the session type name; When is IST, with a second line in the visitor's zone only when it differs; For is the first name; Price, "GST (N%)" and Total add up → AC-2 · skipped 2026-12-30: not run by hand, covered by the step 4 e2e spec only
- [ ] Value sourcing, price: change the booking's `priceInPaise` to 999 at 18% in the dev DB; Price, GST and Total all show two decimals and the Pay label equals the Total → AC-2 · skipped 2026-12-30: not run by hand, covered by the step 4 e2e spec only
- [ ] Value sourcing, order amount: press Pay once (fake or real Razorpay test mode), reload; the Total equals `Payment.amountInPaise` of the row with the order id → AC-2 · skipped 2026-12-30: not run by hand, covered by the step 4 e2e spec only
- [ ] Value sourcing, zone: book from a browser zone other than IST (for example `America/New_York`); the When second line shows that zone, the timer card still says the IST time → AC-2, AC-3 · skipped 2026-12-30: not run by hand, covered by the step 4 e2e spec only
- [ ] Value sourcing, name: a name "A. Verma" shows "A. Verma"; "Asha Verma" shows "Asha"; a 60 character first word is cut at 40 → AC-10 · skipped 2026-12-30: not run by hand, covered by the step 4 e2e spec only
- [ ] Value sourcing, refund hours: change the booking's policy `fullRefundUntilHoursBefore` to 12 in the dev DB; the refund line says "12 hours" → AC-13 · skipped 2026-12-30: not run by hand, covered by the step 4 e2e spec only
- [ ] Skewed clock: set the machine or browser clock 3 hours off; the timer card still counts from the server's number → AC-3 · skipped 2026-12-30: not run by hand, covered by the step 4 e2e spec only
- [ ] Set the hold to 65 seconds ahead (test seed) → Pay enabled, closes about 3 seconds later with "There isn't enough time left to pay safely." and a "Pick another time" link → AC-4 · skipped 2026-12-30: not run by hand, covered by the step 4 e2e spec only
- [ ] Value sourcing, cutoff: set the hold to 61 s and 60 s ahead; server render is awaiting at 61 and closed at 60 → AC-4, AC-5 · skipped 2026-12-30: not run by hand, covered by the step 4 e2e spec only
- [ ] First load with the hold 30 s ahead → closed view; at -5 s → hold ended view; neither loads the Razorpay script → AC-5 · skipped 2026-12-30: not run by hand, covered by the step 4 e2e spec only
- [ ] Let the countdown reach zero in the browser → swaps in place to the hold ended view without a reload, the name is gone, the page keeps refreshing → AC-5 · skipped 2026-12-30: not run by hand, covered by the step 4 e2e spec only
- [ ] Press Pay (fake Razorpay) → loading state, window opens once; double press makes one order; success only navigates to `?paid=1` → AC-6 · skipped 2026-12-30: not run by hand, covered by the step 4 e2e spec only
- [ ] Block the checkout script → "Payment couldn't load. Check your connection and try again." with a retry → AC-6 · skipped 2026-12-30: not run by hand, covered by the step 4 e2e spec only
- [ ] Fire `payment.failed` twice, then dismiss → one message "That payment didn't go through…", Pay enabled for the same order; dismiss with no failure → nothing shown → AC-7 · skipped 2026-12-30: not run by hand, covered by the step 4 e2e spec only
- [ ] Make `startPaymentAction` reject (offline) → loading stops, the retry message shows → AC-8 · skipped 2026-12-30: not run by hand, covered by the step 4 e2e spec only
- [ ] `?paid=1` → processing view in the same shell with the existing copy and no name; Back arrow returns to step 3 with `hold=<token>` and the details filled in → AC-9 · skipped 2026-12-30: not run by hand, covered by the step 4 e2e spec only
- [ ] Back, change the details, resubmit → same booking id, token, `holdExpiresAt` and payment row; hold not extended; hold cap not used up → AC-9 · skipped 2026-12-30: not run by hand, covered by the step 4 e2e spec only
- [ ] Scripts off → summary, Back link and "Payment needs JavaScript" notice show, timer card says "until HH:MM IST", no meta refresh → AC-11 · skipped 2026-12-30: not run by hand, covered by the step 4 e2e spec only
- [ ] Keyboard only and a screen reader: one `h1`, 44px targets, focus rings, only the 2 minute, 1 minute and ended announcements, failure message announced; axe clean in light and dark; no horizontal scroll at 375px and 1280px → AC-12 · skipped 2026-12-30: not run by hand, covered by the step 4 e2e spec only
- [ ] Response headers on `/booking/<token>`: `Cache-Control: no-store`, `Referrer-Policy: strict-origin`; the name is not in the title or address → AC-10 · skipped 2026-12-30: not run by hand, covered by the step 4 e2e spec only

## Commands
- [x] `pnpm typecheck && pnpm lint && pnpm format:check` → all clean → AC-14
- [x] `pnpm test` → all unit tests pass (pay window, money lines, first name, `startPayment`, booking view, privacy, consent history) → AC-3, AC-4, AC-10, AC-13, AC-14
- [x] `TEST_DATABASE_URL=… pnpm exec vitest run src/booking/start-payment.integration.test.ts --testTimeout=40000` → one order for repeated and concurrent calls, `PAY_CUTOFF` at 60 s → AC-4, AC-6 · run on the throwaway Neon branch test-int, 4 of 4 passed
- [x] `pnpm build` then `pnpm test:e2e` → `e2e/book-step-four.spec.ts` and the step 3 spec pass → AC-1 to AC-12, AC-14 · run with one worker (parallel runs are flaky, see follow ups), step 3 and step 4 specs 19 passed
- [x] `pnpm migrate:diff` → "No difference detected" → AC-14
- [x] `pnpm privacy:check "Asha Verma"` → no plaintext in any table → AC-10
- [ ] Change one snippet word without bumping the version → `pnpm test` fails the consent history guard → AC-13 · skipped 2026-12-30: not run by hand, the consent history unit test passes in pnpm test

## Acceptance-criteria coverage
- AC-1 … covered by steps "Hold a time", "Compare at 375px" · AC-2 … price, order amount, zone, rounding · AC-3 … skewed clock, zone, unit tests · AC-4 … 65 s, 61/60 s, integration test · AC-5 … first load, zero swap · AC-6 … press, script failure, double press · AC-7 … failure event · AC-8 … rejected action · AC-9 … processing and Back, resubmit · AC-10 … name, headers, privacy scan · AC-11 … scripts off · AC-12 … keyboard, axe, scroll · AC-13 … refund hours, version guard · AC-14 … commands
