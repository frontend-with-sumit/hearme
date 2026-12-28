# Review, feat/core-booking-thread (booking step 2 only), 2026-12-28

**Reviewed by**: claude-opus-5-5 (author on sonnet)
**Scope**: 51 files, branch vs main narrowed to step 2 (`git diff f5ae3f6..HEAD`: commits 4b0dc5d, 9d1d92a, d7cef8a)
**Verdict**: Approve with nits

## Summary
The change replaces the throwaway slot generator with one pure `computeOpenStarts` used by both the `/book` step 2 page and `startBooking`. It adds a server-rendered calendar driven by the page address, a time zone line, and a placeholder step 3, plus the hours schema, the migration and the seed. The core logic is correct against spec 0007 AC-2: IST dates and weekdays, a grid counted from each range start, half-open overlap, stored `blockedRange` for bookings, the hold rule matching `createBookingHold`, and `maxPerDay` by IST start date. It is well tested (165 unit tests pass locally). No blockers or majors. The headline issues are small: the `tz` value is not canonicalised before it keys a module-level cache, zone detection still runs on the `step=details` fallback, and the step 3 page title is wrong.

## Minor

### 🟡 `tz` is not canonicalised, and it keys an unbounded module-level cache, `src/booking/calendar-view.ts:15`, `src/booking/step-two-params.ts:44`, `src/booking/time-zone.ts:10`
**Problem**: `isValidTimeZone` accepts any string that `Intl` accepts. That includes any case variant of a zone name (`aSiA/kOlKaTa` resolves to `Asia/Calcutta`) and offset zones such as `+05:30`. Both were checked on Node 26. The raw value is then used as the key of `dateFormatters`, a module-level `Map` that never evicts, and it flows into links, the `<select>` and the booking's stored `timeZone`.
**Why it matters**: Crafted `?tz=` values (there are effectively unlimited case permutations) grow the map without bound on a warm Fluid instance, which is a slow memory leak. The cache is also shared mutable state, against the AGENTS.md rule. Lower-case `asia/kolkata` misses `isIst`, so it shows "India Standard Time (UTC+05:30)" instead of the snippet. An offset zone shows "GMT+05:30 (UTC+05:30)" and is appended to the select list.
**Suggested fix**: In `parseStepTwoParams` and the `startBooking` schema, canonicalise with `new Intl.DateTimeFormat("en", { timeZone }).resolvedOptions().timeZone`. Accept the value only if it is in `Intl.supportedValuesOf("timeZone")` or is a known alias (for example `Asia/Calcutta`). Drop the module-level formatter cache, or bound it to the supported list.

### 🟡 Zone detection still runs on the `step=details` fallback, `src/app/book/page.tsx:357`
**Problem**: AC-4 says the detect script "does not run when `tz` is present or on `step=details`". When `step=details` has a missing or stale `slot`, `resolveStepView` returns a `kind: "time"` view. The page then renders `<ZoneDetect />` whenever `tzGiven` is false, so the script rewrites a `step=details` address.
**Why it matters**: This is a spec deviation. The visitor sees the alert page redraw once in a new zone, which can move focus away from the server-rendered alert that comes first in the content.
**Suggested fix**: Pass the requested step into the view (or check `view.kind === "time"` from `resolveBookView`), and render `ZoneDetect` only for `step=time`. Add a page test for it.

### 🟡 The step 3 page title says "Choose a date and time", `src/app/book/page.tsx:126-130`
**Problem**: `generateMetadata` falls through to `snippets.stepTwoTitle` for every step view that is not `time`. That includes the placeholder step 3 (`kind: "details"`, whose `h1` is "Your details"), the not-open message and the no-times message.
**Why it matters**: The page title no longer describes the page (WCAG 2.4.2 Page Titled). Screen reader users hear the wrong step on arrival.
**Suggested fix**: Choose the title per `step.kind`: `detailsStepHeading` for details, and the closed or no-times wording for those views. Assert it in `page.test.ts`.

### 🟡 The migration test checks SQL text, not behaviour, `src/booking/availability-settings.test.ts:133`
**Problem**: "only fills the empty seed value" only asserts that the SQL contains the `WHERE` clause. The spec scenario is "the migration fills `{}` only, leaves edited hours alone". Nothing runs the update against a real row.
**Why it matters**: The guard is weak. A later edit (for example `'{}'` changed to `'[]'`, or an added `OR` clause) could still pass.
**Suggested fix**: Add an integration test against the CI Postgres that runs the migration's `UPDATE` on one `{}` row and one edited row, and checks the result.

## Nits
- ⚪ `src/booking/zone-detect.tsx:21`: skips IST browsers, while AC-4 says to always add `tz` once. This is harmless, but it is an undocumented deviation; either note it in the spec or follow the spec.
- ⚪ `src/booking/load-availability.ts:17-19,44-45`: repeats the IST offset and day-start math from `availability.ts:15,50`. Export one `istDayStartMs` and reuse it.
- ⚪ `src/booking/availability.ts:87-93`: the `bookedPerDay` reduce copies the `Map` on every booking (O(n²)). This is fine at current volume, but a plain local count is simpler.
- ⚪ `src/booking/step-two-view.ts:87`: with `bookingWindowDays` set to 0 the calm message reads "No times are open in the next 0 days".
- ⚪ `src/booking/start-booking.ts:199`: "Generated slot has an invalid range" refers to the deleted generator.
- ⚪ `src/booking/date-picker.tsx:128`: `aria-live="polite"` on the month heading does nothing on a full server render.
- ⚪ `src/booking/time-zone-line.tsx:47`: renders roughly 420 `<option>`s on every step 2 page. Acceptable, but it adds weight to each render.

## Strengths
- One pure, clock-injected `computeOpenStarts` is shared by the page and `startBooking`, and `blockedRangeFor` is exported rather than copied. The page and the action cannot drift, and the overlap and hold rules match the database's own rules exactly (stored `blockedRange`, `>=` for hold expiry against `holdExpiresAt < now()`).
- Privacy and robustness are handled with care. The bookings read selects schedule columns only, with a test. Every address value is parsed to `undefined` and never throws. Unusable settings give a calm `Result` and a log entry with field names only.
- The test matrix is thorough. Every test injects `now`. Coverage includes the minimum-notice and window edges, the IST date versus the visitor's date, a clock-change label clash, the three-read budget, and Playwright runs with scripts on and off.

## Test coverage
The pure function (`availability.test.ts`), the schema, the calendar helpers, param parsing, the view resolver, the zone helpers and the page paths (`page.test.ts`) are all covered. `startBooking` has integration tests for unopen, raced, notice-crossing and NOT_OPEN cases, and the e2e covers AC-13. Gaps: no test that `ZoneDetect` stays off on `step=details`; no title assertion for step 3 or the calm messages; the migration's "leave edited hours alone" behaviour is checked only as text; and no test covers case-variant or offset `tz` values.
