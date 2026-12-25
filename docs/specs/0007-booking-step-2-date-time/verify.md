# Verify: Booking step 2, date and time · spec 0007 · updated 2026-12-25
_Steps derived from spec 0007 acceptance criteria. `/check verify` runs these; `/test` locks the durable ones._

## UI / manual
- [ ] Open `/book`, choose a session, press "Choose a time" → step 2 shows "2/4" with two filled segments, one `h1` "When suits you?", a month calendar, the day heading with "30 min" or "60 min", a three column time grid, the zone line and "Continue" with the note. Compare with Figma node `4:166` at 375px and 1280px, light and dark → AC-1
- [ ] Day cells and arrows measure at least 44px by 44px; no horizontal scroll at 375px or 1280px → AC-1, AC-12
- [ ] Open step 2: the first month with an open date shows, the earliest open date is selected with a ring, days with times are links with a dot, others are plain muted text with an accessible name saying "not available", neighbouring month days are muted and not links → AC-3
- [ ] Use each month arrow: it leads to the nearest month that has an open date; at the first and last month with dates the arrow is not a link → AC-3
- [ ] Set the booking window so no date is open (or `maxPerDay` to 0): the page shows "No times are open in the next N days. Please check back soon." with the crisis notice, and nothing is logged as an error → AC-3
- [ ] Times for the day read like "4:30 PM", in order; arrow keys move the chosen time; Tab reaches every open day and arrow in order with a visible focus ring → AC-4, AC-12
- [ ] Press "Continue" with no time chosen, with scripts: the message "Please choose a time." shows and takes focus; without scripts: the same message is first in the page and in the tab title → AC-6
- [ ] Choose a time and press "Continue" → address is `/book?step=details&session=…&slot=…&tz=…`; step 3 reads "3/4", shows the time in your zone and in IST, the time fields are hidden, no time list → AC-6, AC-7
- [ ] On step 3, Back returns to step 2 with the same day and time checked → AC-7
- [ ] Step 2 and step 3 write nothing: no booking row, no payment, no cookie, no request to another origin → AC-7, AC-10

## Value sourcing (vary the input and check the output)
- [ ] Which starts are open: change `weeklyHours`, `blockedDates`, `bufferMinutes`, `minNoticeMinutes`, `bookingWindowDays` and `maxPerDay` one at a time in the database and reload; the page follows each → AC-2, AC-9
- [ ] Session length: step 2 for the 30 minute and the 60 minute session shows "30 min" and "60 min", and the last time of a range is the range end minus that length → AC-2
- [ ] "Now": a time exactly at now plus minimum notice is offered, one minute earlier is not → AC-2
- [ ] Visitor zone: open with `tz=America/New_York` and `tz=Pacific/Auckland`; a time near their midnight sits on the right date, the zone line reads for example "Eastern Standard Time (UTC−05:00)", and `tz=Mars/Olympus` falls back to IST without an error → AC-3, AC-4, AC-5
- [ ] Zone suggestion: with scripts, a browser in New York gets `tz=America/New_York` added once and no loop; an Indian browser gets nothing added; no scripts shows IST → AC-4
- [ ] Month and date: `month=2027-01` selects that month's earliest open date; `date=` a closed day falls back; a valid open `slot` overrides both; a repeated parameter uses the first value → AC-5
- [ ] Bad values: `month=x`, `date=2026-02-30`, `slot=garbage`, a `slot` that is no longer open → page renders (200); a bad or stale slot shows "That time is no longer available. Please choose another." → AC-5
- [ ] Zone change: "Change" → pick a zone → "Update" keeps `session`, drops `month`, `date`, `slot` → AC-4
- [ ] Padding rule: with a booking 11:00 to 12:00 and a 15 minute buffer, 60 minute starts at 10:00 to 12:00 are missing and 9:30 and 12:30 are open; a lapsed hold does not block → AC-2
- [ ] Time labels around a clock change (1 November, New York) add the zone name only to the repeated labels → AC-4
- [ ] Copy: every phrase on step 2 comes from `src/legal/content/snippets.ts`; change one word without a new consent version and the consent history test fails → AC-11

## Commands
- [ ] `pnpm test` → all unit and integration tests pass (set `TEST_DATABASE_URL`) → AC-2, AC-8, AC-9, AC-13
- [ ] `pnpm test:e2e` → `e2e/book-step-two.spec.ts`, `book-step-one.spec.ts` and `legal.spec.ts` pass → AC-1 to AC-7, AC-10, AC-12, AC-13
- [ ] `pnpm migrate:diff` → "No difference detected"; `pnpm migrate:check` passes → AC-9
- [ ] On a database whose `weeklyHours` is `{}`, `prisma migrate deploy` fills Monday to Saturday 10:00 to 13:00 and 15:00 to 18:00 and leaves edited hours alone → AC-9
- [ ] `pnpm lint`, `pnpm typecheck`, `pnpm format:check` → clean → AC-12
- [ ] Break the hours (set `weeklyHours` to `[]`), reload step 2 and submit step 3 → "Booking is not open right now. Please check back soon.", an error in the log with field names only, never a 500 → AC-8, AC-9
- [ ] Submit step 3 for a time just taken (or one that crossed minimum notice) → "That time was just taken. Please choose another." with a link to step 2 for the same session and zone, and no row written → AC-8

## Acceptance-criteria coverage
- AC-1 … Figma compare, size checks · AC-2 … availability tests, padding and notice steps · AC-3 … calendar steps, arrows, no times · AC-4 … times, zone line, zone change, suggestion · AC-5 … month, date, slot, bad values · AC-6 … Continue with and without a time · AC-7 … step 3 placeholder, Back · AC-8 … closed and taken submit · AC-9 … hours schema, migration, not open · AC-10 … no write, no cookie, no other origin · AC-11 … copy and consent test · AC-12 … keyboard, targets, axe, scroll · AC-13 … `pnpm test`, `pnpm test:e2e`
