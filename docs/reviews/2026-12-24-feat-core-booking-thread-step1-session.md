# Review, feat/core-booking-thread (booking step 1 session, commits 48033fd and 8e3c385), 2026-12-24

**Reviewed by**: Opus 5.5 (author on Sonnet)
**Scope**: 34 files, branch vs main (narrowed to `git diff ddd615a HEAD`)
**Verdict**: Approve with nits

## Summary
The change adds step 1 of the booking flow: a native radio `GET` form on `/book` that keeps the step and the chosen session in the address, a pure `resolveBookView` that decides which screen to show, a tagline column with a guarded data migration, one `priceIncludingGst` function shared by the cards and the Razorpay Order, and a `sessionTypeId` input on `startBooking` that the server checks again. The money path is correct (the charged amount and `Payment.amountInPaise` now use the price including GST, while `Booking.priceInPaise` stays the price before GST, and no code reads `Booking.priceInPaise` as an amount paid). Typecheck passes and the touched unit tests pass (28 of 28). The findings are small: arbitrary size values where tokens exist, one edge case that departs from AC-4, and a few gaps in tests.

## Minor

### 🟡 Arbitrary type and spacing values instead of tokens, `src/app/book/page.tsx:152`
**Problem**: The step 1 screen uses many arbitrary values: `text-[2.125rem]` next to `text-heading-1` on the same `h1` (two font sizes on one element, so which one wins depends on how Tailwind orders the rules), `text-[0.9375rem]` (page.tsx:156), `p-[18px]` (page.tsx:169), `text-[1.4375rem]`, `text-[1.25rem]`, `text-[0.875rem]`, `size-[22px]`, `min-h-[88px]` (session-picker.tsx:45 to 67), and `pb-[18px]`, `text-[0.8125rem]` (booking-shell.tsx:32, 42). Several equal existing tokens: 0.875rem is `text-body-small`, 0.8125rem is `text-helper` or `text-eyebrow`, 0.9375rem is `text-label`, 1.25rem is `text-lead`.
**Why it matters**: AC-1 asks for design system parts and tokens only. The raw hex lint does not catch these, so the screen can drift from `design.md` without any guard failing, and the conflicting `h1` classes may render 32px or 34px depending on build order.
**Suggested fix**: Use the matching existing tokens. Where Figma truly needs a new size (the 34px question, the 23px card title), add a token to `globals.css` and `design.md`, and drop the duplicate `text-heading-1` or the arbitrary size on the `h1`.

### 🟡 One bookable session plus a bad or missing value gives a mixed state, `src/booking/book-view.ts:51`
**Problem**: With exactly one bookable session, a present but bad `session` returns `selectedId: only` together with `error: "unavailable"`, and `step=time` with no session returns `selectedId: only` with `error: "choose"`. AC-4 says a bad value opens step 1 "with nothing selected", and the second case shows "Please choose how long you would like to talk." while a card is already chosen.
**Why it matters**: Only reachable through a hand typed or stale address while a single session is bookable, but the message then contradicts the screen, which is confusing for a screen reader user who hears the alert first.
**Suggested fix**: Decide which rule wins (AC-2 preselect or AC-4 nothing selected) and either drop the preselect when an error is shown, or drop the "choose" error when a single session is preselected. Add a unit test for the single session plus error cases; none exists today.

### 🟡 The step 2 session error and the closed page are not tested where they render, `src/booking/booking-form.tsx:71`
**Problem**: The server side of AC-5 is well covered (`start-booking.integration.test.ts`), and AC-10 is covered at the `resolveBookView` level, but nothing checks that the form shows `errors.session` with the "Choose a session again" link to `/book`, or that `/book` with no bookable session renders the calm message, the crisis notice and logs an error instead of a 500 (a critical scenario in the spec).
**Why it matters**: Both are error paths a visitor sees; a regression in the form or the page would pass every current test.
**Suggested fix**: Add a small render test or an e2e case for each (for the closed page, flip `isBookable` in a test database or stub the loader).

### 🟡 The migration's data fix is never run against Postgres, `prisma/migrations/0003_session_type_tagline/migration.sql:9`
**Problem**: The test checks that the SQL text contains the launch literals, but neither the guarded `UPDATE` of the old ₹1,500 plus 18% row nor the `WHERE NOT EXISTS` insert is executed in any test. The real Postgres test of `ensureSessionTypes` only covers the "both rows already exist" case.
**Why it matters**: This statement changes a live price on a deployed database. A typo in a guard column (for example a mistyped `"gstRatePercent"`) would only show up at deploy time.
**Suggested fix**: Optional but cheap: an integration test that inserts the old seed row into a scratch schema, runs the two data statements, and checks the result, plus a run where the row was edited and must stay untouched.

### 🟡 A failed test can leave a bookable "taxed" session in the shared test database, `src/booking/start-booking.integration.test.ts:361`
**Problem**: The AC-6 test creates a bookable 30 minute row named "taxed" at ₹1,180. Cleanup relies on every booking that references it having been pushed to `bookingIds` first; if the test fails between `startBooking` and `bookingIds.push`, the `sessionType.deleteMany` in `afterAll` fails on the foreign key and the row stays.
**Why it matters**: The e2e run seeds and reads the same database in CI; a leftover bookable row makes step 1 show three cards, and `findFirstOrThrow({ durationMinutes: 30 })` in other files may pick it.
**Suggested fix**: Make the row not bookable right after the booking is made, or clean up by `sessionTypeId` (delete payments and bookings for the extra session ids) before deleting the rows.

## Nits
- ⚪ `src/app/book/page.tsx:29`, the `lucide-react` and `@/components/ui/icon` imports sit after the local imports, out of the file's grouping.
- ⚪ `e2e/book-step-one.spec.ts:185`, the three `Tab` presses do nothing useful because `first.focus()` follows, and the test title says "every card shows a focus ring" while only one card is checked.
- ⚪ `e2e/book-step-one.spec.ts:250`, `not.toContain("session=")` after a click that never submits is always true, so it does not test that the address carries only the session id.
- ⚪ `src/booking/session-types.ts:70`, `ensureSessionTypes` could return `readonly number[]` to match the functional and immutable rule.

## Strengths
- `resolveBookView` is a clean pure function with a small discriminated union, and the page, the metadata title and the tests all go through it, so the address rules live in one place.
- The money path is careful: one `priceIncludingGst` for display and charge, the server never trusts a price or length from the browser, an unusable session writes nothing, and the AC-6 integration test checks the Order amount and the stored snapshot separately.
- Real progressive enhancement: native radios in a `fieldset`, a plain `GET` form, the server rendered alert and page title for the no script case, and e2e runs with JavaScript disabled.
- The migration literal test ties the SQL values to `LAUNCH_SESSION_TYPES`, so the two cannot drift silently.

## Test coverage
Well covered: price maths and Indian grouping (unit), address resolution including repeated values and unknown steps (unit), `parseSessionParam` (unit), `ensureSessionTypes` with a fake client plus a real Postgres idempotence check, `startBooking` rejection of missing, malformed, unknown and retired sessions with no hold, order or payment, the 60 minute booking range and snapshot, and GST on the Order amount (integration), and the AC-12 flows, no script runs, axe in both themes, reflow and privacy (e2e). Not covered: the step 2 session error alert and its link, the closed page render and log, the single session plus error edge cases, and executing the migration's data statements.
