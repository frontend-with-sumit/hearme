# 0007. Booking step 2: choose a date and time

**Date**: 2026-12-24
**Status**: In Progress

## Summary

This designs the second screen of the booking flow, where a visitor picks a day on a month calendar and then a start time, in their own time zone. It replaces the throwaway slot list (ten fixed times) with real rules: her weekly opening hours, blocked dates, a buffer between sessions, minimum notice, how far ahead people can book, and a limit per day. Only open times are shown. Nothing is stored and no hold is taken on this screen: the visitor's place lives in the page address, and the single real hold is created in step 3 together with their details, so a booking never exists without contact details. Until items 11 and 12 are built, "Continue" leads to today's booking form as a placeholder step 3.

## Requirements

**User stories**:
- As a visitor, I want to see only days and times I can really book, in my own time zone, so that I never pick something that turns out to be unavailable.
- As a visitor on a phone, with a screen reader, or without scripts, I want to choose a day and a time by touch, keyboard and plain links, so that I am never blocked.
- As the listener, I want my opening hours, buffer, notice, booking window and daily limit to decide what is offered, and nothing about my own calendar or other bookings to show, so that I control my day and my privacy.

**Acceptance criteria** (the contract, each criterion is IDed and independently checkable):
- **AC-1**: `/book?step=time&session=<id>` shows step 2, built to the Figma frame "2 · Date & time" (node `4:166`): the shell reads "2/4" with two filled segments; the Back link goes to `/book?session=<id>`; the page's one `h1` is "When suits you?"; a month calendar (month name with previous and next arrows, weekday row starting Monday, day cells); under it the chosen day's heading ("Thursday, 8 October") with the session length on the right ("60 min"), a three column grid of start times, the time zone line ("India Standard Time (IST) · Change"), and in the footer a "Continue" button with the note "Only open times are shown. Nothing from…" in the Figma wording. It matches the Figma screenshot at 375px and 1280px, light and dark (checked by a side by side compare), and uses design system parts and tokens only. One deliberate change from Figma: day cells are at least 44px by 44px (Figma draws 42px), because this project requires 44px touch targets; the grid gap shrinks to fit.
- **AC-2**: One pure function decides which session starts are open. A start is open only when all of these hold, with every date, weekday and clock time read in IST (`Asia/Kolkata`): (a) its IST date is not in `blockedDates`; (b) its start and end fall inside one `weeklyHours` range for that IST weekday, on a 30 minute grid counted from the range start, so the last start is the range end minus the session length; (c) its start is at or after now plus `minNoticeMinutes`; (d) its IST date is no later than today (IST) plus `bookingWindowDays` minus 1, so today is day 1 and a value of 30 gives exactly 30 bookable dates; (e) its padded range (the session padded by half the current `bufferMinutes` each side, computed with `blockedRangeFor`, the rule `createBookingHold` uses) does not overlap the stored `blockedRange` of any active booking, nor any busy block padded the same way (all ranges are half open `[)`, so ranges that only touch do not overlap; existing bookings use their stored range, as the database constraint does, not a recomputed one); (f) the number of active bookings starting on that IST date is below `maxPerDay`. An active booking is `CONFIRMED`, `COMPLETED`, or `HELD` with `holdExpiresAt` at or after the injected `now` (a `HELD` row with a null `holdExpiresAt` counts as active); a `HELD` booking whose hold has elapsed counts as free, matching what `createBookingHold` does to it. `COMPLETED` is included only so an earlier session today counts toward `maxPerDay`; it cannot overlap anything. The page uses the injected clock and the database uses its own `now()`, so a start can differ at the exact boundary; the database stays the judge. Busy blocks are an input that is empty today (see Follow-up).
- **AC-3**: The calendar marks a date as available (a link with a dot under the number) when it has at least one open start, with the date taken in the visitor's time zone, and everything else as not available (plain text, muted, not a link, with an accessible name saying so). Days of neighbouring months are shown muted and are not links. Each arrow links to the nearest month in its direction that has an available date (read from the open starts in the visitor's zone), and is not a link when there is none, so an arrow never leads to an empty calendar. With no `month` in the address the page opens on the first month that has an available date; with no `date` it selects the earliest available date in that month. Changing month selects that month's earliest available date. A selected day is not shown by colour alone (a ring plus `aria-current="date"`). When no date at all is open in the window, the page shows a calm message "No times are open in the next {days} days. Please check back soon." (with the crisis notice and footer) and logs nothing as an error; this is different from the AC-9 not open message, which means the settings are unusable.
- **AC-4**: Times for the selected day are shown in the visitor's zone as 12 hour clock with capital "AM" or "PM" (for example "4:30 PM"), in start order (when two labels on one day would read the same because of a clock change in the visitor's zone, the short zone name is added to those labels, for example "1:30 AM EDT" and "1:30 AM EST"), as native radio inputs named `slot` inside a `fieldset`, each at least 44px high. The time zone line shows the zone's long name and its offset at one instant: the selected time, else the first open start of the selected day, else now ("India Standard Time (IST)" for `Asia/Kolkata`, otherwise for example "Eastern Standard Time (UTC−05:00)", built from `Intl` `longOffset` by turning `GMT` into `UTC`, `-` into `−`, and a bare `GMT` into `UTC+00:00`) and a "Change" disclosure (a native `<details>`) holding a `<select>` of every zone from `Intl.supportedValuesOf("timeZone")` plus an "Update" button that submits with `GET`. Changing zone keeps `session` and drops `month`, `date` and `slot`. With no `tz` in the address the page shows IST; a small client script then reads the browser zone and, once, replaces the address with the same page plus `tz=<zone>` (no loop, because `tz` is then present), keeping `slot` (it is an instant) and dropping `month` and `date` so AC-5 re derives them in the new zone; it does not run when `tz` is present or on `step=details`, and not when a time is already checked in the form. Nothing is stored and no cookie is set.
- **AC-5**: The address is the whole state: `step`, `session` (spec 0006), `month` (`YYYY-MM`), `date` (`YYYY-MM-DD`, in the visitor's zone), `slot` (a UTC instant like `2026-12-28T05:00:00Z`) and `tz` (an IANA zone). A bad or unusable value never causes an error page: an invalid `session` follows spec 0006 AC-4 (step 1 with its message); an invalid `tz` is treated as absent; an invalid `month` or `date`, or one outside the window or with no open start, is treated as absent (then AC-3 picks); an invalid `slot`, or a `slot` that is no longer open, is dropped and the page shows the alert "That time is no longer available. Please choose another." Repeated parameters use the first value. Precedence: a valid open `slot` decides `date` and `month` (its date in the visitor's zone) and overrides conflicting values; otherwise `date` decides `month`; otherwise AC-3 picks. `slot` is written with `toISOString()` (so it has milliseconds), and any ISO datetime that parses is accepted and compared by epoch milliseconds, never by string.
- **AC-6**: "Continue" is a `GET` form (`step=details`, `session`, `tz`, `slot`, plus hidden `month` and `date` so the alert page keeps the visitor's place). With no time chosen it is never disabled: pressing it keeps the visitor on step 2 and shows the alert "Please choose a time." (fieldset `aria-invalid`, tied to the message by `aria-describedby`); with scripts a small client check stops the submit and moves focus to the message, and without scripts the server renders the same alert first in the content and in the page `<title>`. With a valid open `slot`, it goes to `/book?step=details&session=<id>&slot=<utc>&tz=<zone>`.
- **AC-7**: `step=details` with a valid session and an open slot shows today's booking form as a placeholder step 3: the shell reads "3/4", the Back link returns to step 2 with `session`, `tz` and `slot` kept, the chosen time is shown read only in the visitor's zone and in IST, and the form carries `sessionTypeId`, `slotStart` (the UTC instant) and `timeZone` (the validated `tz`, not a browser guess) as hidden fields; the slot list is gone. With a valid session but a missing or no longer open `slot`, the page shows step 2 with the AC-5 or AC-6 alert instead. Step 2 itself writes nothing: no hold, no row, no order.
- **AC-8**: `startBooking` no longer uses the throwaway generator. It loads the same availability data and runs the same pure function as the page; a malformed `slotStart` is `INVALID_INPUT` (as today) and a well formed start that is not open now returns `SLOT_TAKEN`, which the form shows as "That time was just taken. Please choose another." with a link back to step 2 (`/book?step=time&session=<id>&tz=<zone>`), built in the form from its own hidden `sessionTypeId` and `timeZone` (the action result needs no new field). A start that was open at render but crosses the minimum notice before submit is also `SLOT_TAKEN`. If the settings fail `parseAvailabilitySettings` or the row is missing, the action logs an error and returns a calm "Booking is not open right now. Please check back soon." result instead of throwing. A start that passes this check can still lose a race: the database exclusion constraint stays the final judge, and its `SLOT_TAKEN` is shown the same way. `maxPerDay` is enforced in the application only (spec 0002 AC-11), so two bookings racing for different times on the last place of a day may both succeed; this is accepted.
- **AC-9**: The hours data has one shape, validated by one schema in one module that item 22 will reuse. `weeklyHours` is an object with the keys `mon` to `sun`, each a list of `{ start, end }` strings in 24 hour `HH:MM`, with `start` before `end` and ranges in a day not overlapping; a missing key or an empty list means closed. A range may not end at `24:00` or cross midnight. `blockedDates` is a list of real IST calendar dates `YYYY-MM-DD` ("2026-02-30" fails). `bufferMinutes`, `minNoticeMinutes`, `bookingWindowDays` and `maxPerDay` must be whole numbers of at least 0, with `bookingWindowDays` at most 180 so the function stays cheap; `maxPerDay` 0 or `bookingWindowDays` 0 means nothing is bookable. A missing singleton row or data that fails the schema shows the calm message "Booking is not open right now. Please check back soon." (with the crisis notice and footer) and logs an error without personal data, never a 500. The launch hours are Monday to Saturday 10:00 to 13:00 and 15:00 to 18:00 IST, Sunday closed. A migration fills the deployed row with them only where `weeklyHours` is still `{}`, the seed uses the same constant when it creates the row, and a test checks the migration literal equals the constant.
- **AC-10**: Nothing here exposes anything but open times. The bookings read selects only schedule columns (the two ranges, `status`, `holdExpiresAt`), never name, email, phone, note or any envelope, and nothing about why a time is missing is shown. Step 2 stores nothing, sets no cookie, loads no third party script and makes no request to another origin from its own code (the Sentry browser SDK's own reports excepted, as in spec 0006 AC-11). One render makes at most three database reads: the bookable sessions (shared with step 1), the availability settings, and the bookings in the window. `loadAvailability` is wrapped in React `cache()` like `loadSessions`, so the page and its `<title>` share one read, and both come from one pure view resolver. The bookings read selects rows whose `blockedRange` overlaps from the start of today (IST) to the end of the last window day plus the longest session and the buffer, with status `HELD`, `CONFIRMED` or `COMPLETED`, and the hold rule is applied in the pure function.
- **AC-11**: Every visitor facing phrase on this screen is a named plain string in `src/legal/content/snippets.ts` with Figma wording as draft copy (heading, month and weekday labels where not produced by `Intl`, "min" label, zone line parts, "Change", "Update", "Continue", the footer note, the placeholder step 3 summary, all alerts, the not open message and the no times open message), tokens filled at render. `CONSENT_VERSION` moves to the build date with a new `consent-history.json` entry written only when all copy is final; the consent history guard, word rule test and launch guard still pass.
- **AC-12**: The screen meets WCAG 2.2 AA: the calendar days and arrows are real links reachable in order by keyboard with a visible focus ring; the times form one native radio group (arrow keys move the choice) named by the day heading; selected day and selected time are not shown by colour alone; unavailable days have an accessible name that says so; the month name is announced with the arrows; targets are at least 44px; there is no horizontal scroll at 375px or 1280px; and the contrast guard passes in light and dark.
- **AC-13**: Tests cover the pure function across a matrix (30 and 60 minute sessions, range fit, buffer padding with a booking at each side, minimum notice edge, window edge, blocked date, maxPerDay reached, elapsed hold counted free, busy block, a zone behind and ahead of IST including a visitor date that differs from the IST date, and a clock change day with repeated labels). Every test injects `now` and sets its own hours; none depends on the real clock or weekday, the schema, `startBooking` with an unopen and a raced slot, and a Playwright run with scripts on and one with scripts off that picks a day and time, sees the alert for no time, survives bad parameters, changes zone, and lands on step 3 with the chosen time.

## Decision

**Chosen option**: Option 1: One pure availability function, a server rendered calendar driven by the page address, and the hold created in step 3.

Compute open times from the settings and bookings in one pure function used by both the page and `startBooking`, render the calendar and times on the server from `GET` parameters (links and a native form, scripts only add polish), and keep the single real hold at step 3 submit. (basis: spec 0006's address as state pattern, spec 0004's rule that a booking never exists without contact details, a pure decision function with injected time)

**Implementation skills**: `vercel-react-best-practices` (`vercel-labs/agent-skills`, `.agents/skills/vercel-react-best-practices/`) · `tailwind-design-system` (`wshobson/agents`, `.agents/skills/tailwind-design-system/`) · `shadcn` (`shadcn-ui/ui`, `.agents/skills/shadcn/`) · `prisma-client-api` (`prisma/skills`, `.agents/skills/prisma-client-api/`) · `playwright-cli` (`microsoft/playwright-cli`, `.agents/skills/playwright-cli/`)

**Design source**: Figma file `HpHZNlRSHt2aec0CflECzs` ("HearMe UI"), page "Booking flow", frame "2 · Date & time" (node `4:166`, 390 wide, phone only). Desktop reuses the same centred column. Read it with `get_design_context` when building.

## Rationale

Reasoning and options: see [rationale.md](rationale.md).

## Feature design

**Data model sketch**:
No new table or column. Two existing JSON columns on the singleton `AvailabilitySettings` row get a defined shape, and one data fix:

| Field | Shape | Rules |
|---|---|---|
| `weeklyHours` (jsonb) | `{ "mon": [{ "start": "10:00", "end": "13:00" }, { "start": "15:00", "end": "18:00" }], …, "sun": [] }` | keys `mon` to `sun`; times are `HH:MM` 24 hour in IST; `start` < `end`; no overlap inside a day; missing or empty day means closed |
| `blockedDates` (jsonb) | `["2026-12-25", …]` | IST dates `YYYY-MM-DD`; each closes that whole IST day |

Other reads, unchanged: `bufferMinutes`, `minNoticeMinutes`, `bookingWindowDays`, `maxPerDay`, `holdLengthMinutes` (not used by step 2). `Booking`: reads `lower/upper(timeRange)`, `lower/upper(blockedRange)`, `status`, `holdExpiresAt` only.

Migration `fill_launch_weekly_hours`: `UPDATE "AvailabilitySettings" SET "weeklyHours" = '<launch json>'::jsonb WHERE "weeklyHours" = '{}'::jsonb`. A fresh database changes nothing the seed would not create. `pnpm migrate:diff` is empty afterwards.

**State transitions**: none stored. The visitor's place is in the address:

| Address | Shows |
|---|---|
| `/book?step=time&session=<id>` | Step 2 on the first month with an open date, earliest open date selected |
| `…&month=2027-01` | That month; earliest open date in it selected |
| `…&date=2026-12-30` | That date's times (if it has open starts, else as if `date` were absent) |
| `…&slot=<utc>` | That time selected (if still open, else dropped with the "no longer available" alert) |
| `…&tz=<zone>` | Everything in that zone |
| `/book?step=details&session=<id>&slot=<utc>&tz=<zone>` | Placeholder step 3 (existing form) with the time fixed |
| `/book?step=details` with a bad or missing `slot` | Step 2 with the "Please choose a time." or "no longer available" alert |

**What each link and form carries** (so the visitor's place is never lost):

| Control | Parameters |
|---|---|
| Day link | `step=time`, `session`, `tz`, `month`, `date` |
| Month arrow | `step=time`, `session`, `tz`, `month` |
| Continue (form) | `step=details`, `session`, `tz`, `slot`, `month`, `date` |
| Zone Update (form) | `step=time`, `session`, `tz` |
| Back from step 3 | `step=time`, `session`, `tz`, `slot` (the slot decides `month` and `date`) |
| Back from step 2 | `session` only |

**API surface**:
| Endpoint | Method | Key inputs | Key outputs | Auth | Key errors |
|---|---|---|---|---|---|
| `/book` (server rendered page) | GET | `step`, `session`, `month`, `date`, `slot`, `tz` (all optional, first value if repeated) | step 1, step 2 or the placeholder step 3 | public | a bad value shows a message on the right step, never a 4xx or 5xx; no usable hours or settings shows the not open message |
| `startBookingAction` (existing server action) | POST | existing fields; `slotStart` is now checked against the open times | existing result | public | `INVALID_INPUT` (malformed `slotStart`), `SLOT_TAKEN` (not open now, or lost the race) |

New and changed code (names for guidance, the builder may adjust paths):
- `src/booking/availability-settings.ts`: the zod schemas for `weeklyHours` and `blockedDates`, `LAUNCH_WEEKLY_HOURS`, and `parseAvailabilitySettings(row)` returning a `Result` (no throw, no `null`).
- `src/booking/availability.ts`: pure `computeOpenStarts({ now, durationMinutes, settings, bookings, busyBlocks })` returning the open starts, and `isOpenStart(…)`. Uses the half buffer padding rule from `blockedRangeFor` in `src/shared/booking.ts` (export it, do not copy it).
- `src/booking/load-availability.ts`: `loadAvailability(db, now)` reading the settings and one raw query for the window's bookings (the ranges are `tstzrange`, so `$queryRaw`).
- `src/booking/calendar-view.ts`: pure helpers that group open starts by the visitor's zone date, build the month grid (Monday first, neighbouring days muted), and find the first month and earliest date.
- `src/booking/step-two-params.ts`: `parseStepTwoParams(searchParams)` that parses and validates `month`, `date`, `slot`, `tz` and returns clean values (`undefined` when unusable).
- `src/booking/time-zone.ts`: `isValidTimeZone` (moved out of `start-booking.ts`), `timeZoneLabel(zone, at)` and the zone list.
- `src/booking/date-picker.tsx` (calendar and time grid, server component), `src/booking/time-zone-line.tsx` (the `<details>` form), `src/booking/zone-detect.tsx` and an updated `no-choice-guard.tsx` (small client scripts).
- `src/booking/start-booking.ts` and `src/booking/slots.ts`: `startBooking` uses `loadAvailability` and `isOpenStart`; `generateSlots` and `findSlot` are deleted with their test.

**Value sourcing** (every value each action produces or displays, and where it comes from):
| Action | Value produced / displayed | Source |
|---|---|---|
| Step 2 render | which starts are open | `computeOpenStarts` from `AvailabilitySettings` (`weeklyHours`, `blockedDates`, `bufferMinutes`, `minNoticeMinutes`, `bookingWindowDays`, `maxPerDay`), the window's bookings, `now`, and the chosen session's `durationMinutes` |
| Step 2 render | session length | `SessionType.durationMinutes` for the validated `session` (spec 0006) |
| Step 2 render | "now" | the server clock at request time (injected into the pure function) |
| Step 2 render | the visitor's zone | `tz` address value if it passes `isValidTimeZone`, else `Asia/Kolkata`; the browser zone is only the suggestion the client script puts into the address |
| Step 2 render | which month opens | the `month` value if it holds an open date, else the first month with an open date, else none (then the not open message) |
| Step 2 render | which date is selected | the `date` value if it has open starts, else the earliest open date in the month |
| Step 2 render | which time is selected | the `slot` value if it is still open, else none |
| Step 2 render | month name, weekday letters, day numbers, day heading | `Intl.DateTimeFormat` in the visitor's zone with the locale `en-GB` ("October 2026", narrow weekdays Monday first, "Thursday 8 October" checked against Figma and built from parts to add the comma if needed) |
| Step 2 render | time labels | `Intl.DateTimeFormat` with `en-US`, `hour: numeric`, `minute: 2-digit`, in the visitor's zone, so AM and PM are capitals |
| Step 2 render | zone line | `timeZoneLabel(zone, at)`: "India Standard Time (IST)" from a snippet for `Asia/Kolkata` and `Asia/Calcutta`; otherwise the `Intl` long name plus the `longOffset` mapped as in AC-4, at the selected time, else the first open start of the selected day, else now |
| Step 2 render | the "Change" list | `Intl.supportedValuesOf("timeZone")`, plus the current zone if missing |
| Step 2 render | previous and next arrows | the nearest month in each direction that has an available date, from the open starts in the visitor's zone |
| Step 2 render | which date a `slot` belongs to | the `slot` instant read in the visitor's zone |
| Step 2 render | the no times open message days | `bookingWindowDays` |
| Step 2 render | all phrases | named entries in `snippets.ts` (spec 0005), tokens such as `{minutes}`, `{step}`, `{total}` filled at render |
| Continue | `step`, `session`, `tz`, `slot` | hidden inputs for the first three, the checked radio for `slot` (value is the UTC instant) |
| Step 3 placeholder render | the time shown | `slot` in the visitor's zone and in IST |
| Step 3 placeholder render | hidden `timeZone` | the validated `tz` (replaces the browser guess in `booking-form.tsx`) |
| `startBooking` | whether the time is open | the same `computeOpenStarts` on freshly loaded data |
| `startBooking` | the hold's ranges, price, snapshot | unchanged from specs 0004 and 0006 |

**Key invariants**:
- Page and `startBooking` call the same pure function on the same loaded data, so the page never offers what the action would refuse (other than a lost race).
- The database exclusion constraint on `blockedRange` is the final authority for no double booking; the function only avoids offering clashing times.
- The browser never supplies a price, a length, or availability. It supplies ids and a time it saw, and the server checks it again.
- The padding rule is defined once (`blockedRangeFor`) and used by the hold and by this function.
- Dates and weekdays for her rules are always IST; the visitor's zone only changes how times and the calendar days are shown.
- No personal data is read to compute availability.

**Security model**:
Public pages, no sign in, no personal data. All address values are parsed and validated before use, and unusable ones are ignored. The availability read selects only schedule columns, so no encrypted field is read or decrypted. The footer line "Nothing from her calendar is shown" is a promise to a visitor, so it is draft copy under spec 0005's review rules. No new compliance scope beyond spec 0005 (DPDP minimisation: step 2 stores nothing).

**Configuration required**:
None. No new environment variable or credential.

**Critical test scenarios** (each maps to an acceptance criterion in ## Requirements):
- Happy path: open step 2, see the first open date selected with its times, pick another day and a 4:30 PM time, press Continue and land on step 3 with that time fixed, verifies **AC-1**, **AC-3**, **AC-4**, **AC-6**, **AC-7**.
- Rules: with test hours 09:00 to 14:00 and a booking at 11:00 to 12:00 with a 15 minute buffer, 60 minute starts at 10:00, 10:30, 11:00, 11:30 and 12:00 are unavailable while 9:30 and 12:30 are open; a day at `maxPerDay` is not available; a hold past its expiry does not block, verifies **AC-2**.
- Edges of the window: starts exactly at minimum notice, on the last window day (today plus `bookingWindowDays` minus 1), and just after it, verifies **AC-2**, **AC-3**.
- Zones: a visitor in New York and one in Auckland see dates that differ from IST, a time near their midnight lands on the right date, changing zone drops `date` and `slot`, verifies **AC-3**, **AC-4**.
- Failure: bad `month`, `date`, `slot`, `tz` and repeated `session` all render without error; Continue with no time shows the alert; no hours data shows the not open message, verifies **AC-5**, **AC-6**, **AC-9**.
- Race: `startBooking` for a time that was open when the page rendered but is now held returns `SLOT_TAKEN` and writes nothing, verifies **AC-8**.
- Data: the migration fills `{}` only, leaves edited hours alone, and its literal equals the constant, verifies **AC-9**.
- Privacy: no cookie, no foreign origin request, and the bookings read selects no personal column, verifies **AC-10**.
- Accessibility: axe passes in both themes; keyboard reaches every available day and arrows, and arrow keys move the time choice, verifies **AC-12**.
- Copy: change one word of the step 2 copy without a new version and the consent history test fails, verifies **AC-11**.

## Build plan

Build approach: Tracer Bullet (from `AGENTS.md`). First stand up the thin real thread (settings to pure function to page to action), then thicken the screen and its edges.

- [x] 1. Add `availability-settings.ts` (schemas with the AC-9 limits, `LAUNCH_WEEKLY_HOURS`, `parseAvailabilitySettings`), the migration `fill_launch_weekly_hours`, the seed change, and the tests (schema cases, migration fills only `{}`, migration literal equals the constant), satisfies **AC-9**
- [x] 2. Write the pure `computeOpenStarts` and `isOpenStart` with the full unit matrix; export `blockedRangeFor` from `src/shared/booking.ts` and use it, satisfies **AC-2**, **AC-13**
- [x] 3. The thin thread: `loadAvailability` (one raw bookings query selecting schedule columns only), wrapped in React `cache()`, then switch `startBooking` to `isOpenStart` with `SLOT_TAKEN` for a closed start and the calm closed result for bad settings, delete `slots.ts` and `slots.test.ts`, and update every caller and test of `generateSlots` (`src/app/book/page.tsx`, `start-booking.integration.test.ts`, `confirm-flow.integration.test.ts`, `src/payments/handle-razorpay-webhook.integration.test.ts`, and the e2e specs that pick a slot, which must now pick the first open time and not assume weekdays or fixed hours; tests inject `now` or seed hours for every day, so CI on a Sunday or near 18:00 IST still finds an open time), satisfies **AC-2**, **AC-8**
- [x] 4. Parsing and routing: `parseStepTwoParams`, `time-zone.ts` (move `isValidTimeZone`), and the `/book` switch (extend `BookView` in `book-view.ts` with step 2 and step 3 kinds and alerts; an invalid session on any step follows spec 0006 AC-4) for `step=time` (step 2) and `step=details` (placeholder step 3 with the fixed time and the validated `timeZone` hidden field, replacing the browser guess in `booking-form.tsx`), with the not open message, satisfies **AC-5**, **AC-7**, **AC-9**
- [x] 5. Build the screen to the Figma frame: calendar, time grid on native radios, zone line with `<details>`, shell step 2, footer with the note; add the snippets as plain strings (Figma wording, tokens); 44px day cells, satisfies **AC-1**, **AC-3**, **AC-4**, **AC-11**, **AC-12**
- [x] 6. The small client scripts: zone detection (once, only when `tz` is absent) and the no time check generalised from `no-choice-guard.tsx`, with the server rendered alert first, satisfies **AC-4**, **AC-6**
- [x] 7. Edge cases: first month and earliest date logic, arrows disabled at the window ends, dropped stale `slot` with its alert, the no times open message, `step=details` with a bad slot falling back to step 2, no open dates at all, satisfies **AC-3**, **AC-5**, **AC-7**
- [x] 8. Tests: axe on step 2 in both themes, the Playwright spec from AC-13 (scripts on and off), the privacy check with the Sentry exclusion, the bookings read selecting no personal column, satisfies **AC-10**, **AC-12**, **AC-13**
- [x] 9. Bump `CONSENT_VERSION` and append the `consent-history.json` entry once copy is final; compare against the Figma screenshot at 375px and 1280px in light and dark; run `pnpm migrate:diff`, satisfies **AC-1**, **AC-9**, **AC-11**

Before writing any Next.js code, read the matching guide in `node_modules/next/dist/docs/` (this repo's Next.js version has breaking changes, per `AGENTS.md`), in particular how `searchParams` reaches a server page and how a client component replaces the address.

## Consequences

**Positive**:
- Visitors only ever see real, bookable times in their own zone, and her rules live in data that item 22 can edit without touching code.
- No hold, no row and no personal data at step 2, so browsing never blocks a slot and the spec 0004 rule (a booking always has its contact details) stays true.
- Page and action share one function, so they cannot drift.
- Works without scripts, with back, refresh and shared links, like step 1.

**Negative / tradeoffs**:
- The slot can be taken between step 2 and step 3, so the visitor may see "That time was just taken" at step 3. Accepted in exchange for no empty holds.
- Each day change reloads the page (server rendered). It is fast, but not instant.
- Without scripts the page shows IST until the visitor changes the zone, so a visitor abroad without scripts could miss it. The zone line is always visible to reduce that.
- With scripts, the first view renders in IST and then redraws in the detected zone once.
- The scope row says "a hold is taken on selection". This spec changes that, so the scope line needs rewording (see Follow-up).
- The placeholder step 3 is throwaway: items 11 and 12 will split the existing form.
- `maxPerDay` can be exceeded by one under a race (application level only, spec 0002).
- The month grid is built by hand with `Intl`, so the weekday and heading formats must be checked against Figma rather than trusted.

**Neutral**:
- A grid of 30 minutes plus the half buffer on each side means the first start after a booking is the next grid time that clears the buffer (for a 15 minute buffer, 30 minutes after the end).
- `generateSlots` and `findSlot` are removed, as spec 0004 planned.

## Follow-up

- [ ] Scope item 10's "Done when" says "a hold is taken on selection". Reword it to "the chosen time is checked again, and the hold is taken, when details are submitted in step 3" (the scope is owned by `/scope`).
- [ ] Item 13 (Google) and item 22 (availability settings) should feed `busyBlocks` (Google free/busy for `busyCalendarIds`) and replace the launch hours edit path; the pure function already takes `busyBlocks` as an input. Decide the Google failure rule then (hide nothing, or pause booking).
- [ ] Item 11 (details) should replace the placeholder step 3, reuse `BookingShell`, read `session`, `slot` and `tz` from the address, and keep `startBooking`'s re check. Item 12 owns the visible hold countdown and the Upstash rate limit on `startBooking`.
- [ ] Spec 0004 describes a fixed slot generator and a `startBooking` without an availability check. A short edit or `/sync` should note that spec 0007 replaced it.
- [ ] Spec 0006 describes `step=time` as the placeholder form. After this build it is the real step 2, and the placeholder moves to `step=details`.
- [ ] The Figma file has phone frames only. Ask the designer whether desktop wants anything beyond the same centred column (also open from spec 0006), and whether day cells may be 44px as this spec requires.
- [ ] The footer note ("Nothing from…") and the other step 2 lines are draft copy until legal review. Decide whether the launch guard should also block on them (open from spec 0006).
- [ ] `Intl.supportedValuesOf("timeZone")` lists canonical zone names, so a visitor whose browser reports an older name (for example `Asia/Calcutta`) is still accepted but shows as the current name in the list. Confirm this reads well in the select.
- [ ] Confirm during build that no refund or report code depends on `generateSlots`.
