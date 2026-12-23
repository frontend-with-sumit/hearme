# 0006. Booking step 1: choose a session

**Date**: 2026-12-22
**Status**: In Progress

## Summary

This designs the first screen of the booking flow, where a visitor chooses how long they want to talk (30 or 60 minutes), sees the price including GST, and reads a short "Before you book" reassurance card. The choice lives in the page address (`/book?session=<id>`), so the back button, a refresh and a browser with scripts turned off all work, and no server state is stored. It adds one small column to the database (a one line tagline on each session type), seeds the 30 and 60 minute sessions from your Figma design (₹900 and ₹1,600), and sends the chosen session into the booking server action so the slots, the price and the Razorpay order all follow what the visitor picked. Until items 10 to 12 are built, "Choose a time" leads to the existing booking form as a placeholder step 2.

## Requirements

**User stories**:
- As a visitor, I want to pick a session length and see exactly what it costs and what this service is and is not before I commit to a time, so that nothing surprises me later.
- As a visitor on a phone, with a screen reader, or without scripts, I want this screen to work by touch, keyboard and plain links, so that I am never blocked.
- As the listener, I want the session names, taglines, lengths and prices to come from the database (and later from admin), and all the reassurance wording to live in the legal content module, so that nothing is hardcoded in a screen.

**Acceptance criteria** (the contract, each criterion is IDed and independently checkable):
- **AC-1**: `/book` with no `step` value shows step 1, built to the Figma frame "1 · Choose a session" (node 3:61). It has: a top bar with a Back link (to `/`), the "hearme" wordmark and "1/4", and a four segment progress bar with the first segment filled; the question "How long would you like to talk?" as the page's one `h1`; the hint line; the existing crisis notice below the heading (as on `/book` today); one card per bookable `SessionType` ordered by `sortOrder`, each showing the name, the price including GST, and the length line ("N minutes · tagline", or just "N minutes" when the tagline is empty); the "Before you book" card; the three tick rows; and a "Choose a time" button in the footer. It matches the Figma screenshot at 375px and 1280px, light and dark (checked by the side by side compare in task 9), and uses design system parts and tokens only (checked by the existing raw hex lint and token guards).
- **AC-2**: Nothing is selected when the page opens, except when the address carries a valid `session` value (the visitor came back from step 2) or when only one session type is bookable (it is preselected). The button is never disabled. Pressing "Choose a time" with no choice keeps the visitor on step 1 and shows a visible message "Please choose how long you would like to talk." in an alert, with the card group (the fieldset) marked `aria-invalid` and tied to the message by `aria-describedby`. With scripts on, a small client check stops the submit and moves focus to the message. Without scripts the form submits as `GET /book?step=time` with no `session`, and the server render shows the same alert as the first thing in the page content and puts it in the page `<title>`.
- **AC-3**: With a choice made, "Choose a time" goes to `/book?step=time&session=<id>`. That page shows the existing booking form as a placeholder step 2: the shell reads "2/4" with two filled segments, the Back link goes to `/book?session=<id>` (which shows step 1 with that card selected), the slots are generated from the chosen session's length, and the chosen session is carried into the form as a hidden field. This works with scripts turned off, because step 1 is a plain `GET` form built on native `<input type="radio" name="session">` inside a `<fieldset>` (not the Radix `RadioGroup`, whose cards are buttons and cannot be selected without scripts). The placeholder step 2 keeps its current `h1` (moved into a snippet) and the crisis notice.
- **AC-4**: A `session` value that is present but unknown, malformed or not bookable never causes an error page. Step 1 opens with nothing selected and the message "That session is not available. Please choose again." `step=time` with a present but bad `session` shows step 1 with that message. `step=time` with an empty or absent `session` shows step 1 with the AC-2 "Please choose" message instead. Any `step` value other than `time` is treated as step 1. If `session` is repeated (`session=a&session=b`), the first value is used.
- **AC-5**: `startBooking` takes a `sessionTypeId` and checks it on the server: a missing, unknown or not bookable id rejects with `INVALID_INPUT` and `fieldErrors.session` (message "That session is not available. Please choose again."), creating no hold, no Razorpay Order and no `Payment` row. The step 2 form shows that message in its error summary with a link back to `/book` (the form has no visible session field). Names: the address and the error key use `session`; the hidden form field and the action input use `sessionTypeId`. On success the slot rules, `Booking.sessionTypeId` and the stored price and GST snapshot all come from that session type's row. The browser never sends a price or a length.
- **AC-6**: One pure function, `priceIncludingGst(priceInPaise, gstRatePercent)`, gives the price shown on a card, and the same function gives the amount of the Razorpay Order and `Payment.amountInPaise`, so the price shown is the amount charged. At the launch values the cards show exactly ₹900 and ₹1,600. The total in paise is `p + Math.floor((p * r + 50) / 100)` for integer price `p` and rate `r` (nearest paisa, half up). `formatPrice` uses `Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" })`, so lakhs group as in India (₹1,00,000); whole rupees show without decimals ("₹1,600"), other amounts show two decimals. One test covers an amount above one lakh.
- **AC-7**: A migration adds `SessionType.tagline` (text, required, default empty). A shared function `ensureSessionTypes(db)`, used by `prisma/seed.ts` and by tests, creates any missing 30 or 60 minute row by `durationMinutes` and never changes an existing row. The values are 30 minutes "A conversation", tagline "one thing off your chest", 90000 paise, GST 0, sort 0; and 60 minutes "A longer conversation", tagline "room to go deeper", 160000 paise, GST 0, sort 1. An existing row for a length counts as present even if `isBookable` is false, so a retired row is never recreated. The migration also fixes the one old seeded row, only if it still has its untouched seed values, and inserts the 60 minute row if no 60 minute row exists (`WHERE NOT EXISTS`), so a deployed database has both cards without anyone running the seed. A test checks the migration's literal values equal the launch values in code. `pnpm migrate:diff` is empty after the migration.
- **AC-8**: Every visitor facing phrase on this screen is a named entry in `src/legal/content/snippets.ts`, using the Figma wording word for word as draft copy: the question, the hint, the "Before you book" label, the "What this is" and "What it isn't" lines, the terms link text, the three tick rows, the button, the length line, the progress label, the step 2 heading and the error messages. Snippets are plain strings (a function inside the content would be lost by the fingerprint, which turns it into the text "undefined"), so values are tokens filled in at render: `"{step}/{total}"`, `"Step {step} of {total}"`, `"{minutes} minutes"`, and the refund row `"Full refund if you cancel {hours}h or more before."` with the hours from `REFUND_WINDOW_HOURS`. `CONSENT_VERSION` moves to `2026-12-22` with a new `consent-history.json` entry written only once all copy tasks are final, and the consent history guard, the word rule test and the launch guard still pass. The "Read the service terms in plain words" link opens `/terms` in a new tab and says "(opens in a new tab)".
- **AC-9**: The screen meets WCAG 2.2 AA. The cards form one native radio group (a `fieldset` named by the `h1` through `aria-labelledby`), reachable and changeable by keyboard (arrow keys move the choice), with a visible focus ring and a touch target of at least 44px. A chosen card is not shown by colour alone (a thicker border and a filled radio mark). The progress has a text label for screen readers ("Step 1 of 4"); the four segments are decorative. There is no horizontal scroll at 375px or 1280px, and the contrast guard passes in light and dark.
- **AC-10**: With no bookable session type, `/book` shows a calm message "Booking is not open right now. Please check back soon." with the crisis notice and footer still present, and logs an error, instead of a 500 page.
- **AC-11**: Step 1 stores nothing, sets no cookie, loads no third party script and makes no request to another origin from its own code. The Playwright check excludes the Sentry browser SDK's own reports to its ingest host, if the client SDK is on for `/book` (check `instrumentation-client` and the Sentry config when writing it). The address carries only the session id.
- **AC-12**: A Playwright check covers: choosing each card and landing on step 2 where the slot options are 30 minutes long for one card and 60 minutes long for the other (first slot end minus start); the no choice message; an invalid `session` value; the Back link keeping the choice; and the shell labels "1/4" and "2/4".

## Decision

**Chosen option**: Option 1: One `/book` route where the step and the choice live in the URL, with a plain `GET` form for step 1.

Keep one route, read the step and the chosen session from the address on the server, render step 1 as a native radio form that submits with `GET`, pass the validated session id into the existing booking form and server action, and add only a tagline column to the database.

**Implementation skills**: `vercel-react-best-practices` (`vercel-labs/agent-skills`, `.agents/skills/vercel-react-best-practices/`) · `tailwind-design-system` (`wshobson/agents`, `.agents/skills/tailwind-design-system/`) · `shadcn` (`shadcn-ui/ui`, `.agents/skills/shadcn/`) · `prisma-client-api` (`prisma/skills`, `.agents/skills/prisma-client-api/`) · `playwright-cli` (`microsoft/playwright-cli`, `.agents/skills/playwright-cli/`)

**Design source**: Figma file `HpHZNlRSHt2aec0CflECzs` ("HearMe UI"), page "Booking flow", frame "1 · Choose a session" (node `3:61`). The Figma frames cover phone width only; desktop reuses the same centred column.

## Rationale

Reasoning and options: see [rationale.md](rationale.md).

## Feature design

**Data model sketch**:
One change, to an existing table:

| Table | Field | Type | Rules |
|---|---|---|---|
| `SessionType` | `tagline` (new) | text | required, default empty string. The short line after the length, for example "one thing off your chest". |

All other `SessionType` fields (`name`, `durationMinutes`, `priceInPaise`, `gstRatePercent`, `isBookable`, `sortOrder`) are reused as they are. Nothing is stored for step 1 itself. The chosen session lives in the URL until `startBooking` writes `Booking.sessionTypeId`, as it already does.

Migration `add_session_type_tagline`:
- `ALTER TABLE "SessionType" ADD COLUMN "tagline" TEXT NOT NULL DEFAULT ''`
- One guarded data fix: set name, tagline, price, GST and sort on the old seeded row only where `name = '30 minute session' AND "priceInPaise" = 150000 AND "gstRatePercent" = 18 AND "tagline" = ''`.
- One guarded insert: add the 60 minute row only `WHERE NOT EXISTS` a row with `durationMinutes = 60`.
- On a fresh database both statements change nothing that the seed would not also create. A test checks these literals equal the launch values in `session-types.ts`, so the values cannot drift between SQL and code.

Seed rows (created by `ensureSessionTypes` when missing, matched by `durationMinutes`):

| durationMinutes | name | tagline | priceInPaise | gstRatePercent | sortOrder |
|---|---|---|---|---|---|
| 30 | A conversation | one thing off your chest | 90000 | 0 | 0 |
| 60 | A longer conversation | room to go deeper | 160000 | 0 | 1 |

**State transitions** (the visitor's place is in the address, nothing is stored):

| Address | Shows |
|---|---|
| `/book` | Step 1, nothing selected |
| `/book?session=<id>` | Step 1, that card selected (valid id), or with the "not available" message (invalid id) |
| `/book?step=time&session=<id>` | Placeholder step 2 (the existing form) for that session |
| `/book?step=time` with no `session` or an empty one | Step 1 with the "Please choose how long you would like to talk." message |
| `/book?step=time&session=<bad id>` | Step 1 with the "That session is not available" message |
| `/book?step=<anything else>` | Step 1 |

**API surface**:
| Endpoint | Method | Key inputs | Key outputs | Auth | Key errors |
|---|---|---|---|---|---|
| `/book` (server rendered page) | GET | `step` (optional, only `time` is meaningful), `session` (optional, uuid; first value if repeated) | step 1 or the placeholder step 2 | public | a bad or missing `session` shows a message on step 1, never a 4xx or 5xx |
| `startBookingAction` (existing server action) | POST | existing fields plus `sessionTypeId` (hidden, uuid, required) | existing result | public | `INVALID_INPUT` with `fieldErrors.session` for a missing or unusable session, shown in the form's error summary with a link to `/book` |

New pure and shared code (names for guidance, the builder may adjust paths):
- `src/booking/price.ts`: `priceIncludingGst(priceInPaise, gstRatePercent)` and `formatPrice(paise)`.
- `src/booking/session-types.ts`: `ensureSessionTypes(db)`, the launch values, and `parseSessionParam(value: string | string[] | undefined)` (takes the first value, uuid check, returns `undefined` when invalid).
- `src/booking/actions.ts` and `src/booking/start-booking.ts`: read `sessionTypeId`, validate, return `fieldErrors.session`.
- `src/booking/booking-shell.tsx`: top bar, Back link, label, progress. Reused by steps 2 to 4 later.
- `src/components/wordmark.tsx`: the "hear" plus "me" wordmark from the Figma header, reused by the landing page later.
- `src/booking/session-picker.tsx`: the card group on native radio inputs in a `fieldset` (the existing Radix `RadioCardGroup` is not used here because its cards are buttons and cannot be chosen without scripts). Restyle to the same card look with tokens; keep it as a plain server component plus a very small client script for the no choice focus move.

**Value sourcing** (every value each action produces or displays, and where it comes from):
| Action | Value produced / displayed | Source |
|---|---|---|
| Step 1 render | card name, tagline, length | `SessionType.name`, `SessionType.tagline`, `SessionType.durationMinutes` ("N minutes" is built from the column) |
| Step 1 render | price on each card | `priceIncludingGst(SessionType.priceInPaise, SessionType.gstRatePercent)`, formatted by `formatPrice` |
| Step 1 render | card order | `SessionType.sortOrder`, only rows with `isBookable = true` |
| Step 1 render | selected card | the `session` address value, accepted only if it parses as a uuid and matches a bookable row; if exactly one row is bookable, that row |
| Step 1 render | question, hint, card text, tick rows, button, error messages, progress label | named entries in `snippets.ts` (spec 0005) |
| Step 1 render | refund row hours | `REFUND_WINDOW_HOURS` in `src/legal/content/settings.ts`, put into the `{hours}` token of its snippet |
| Step 1 render | length line | `{minutes}` token snippet filled from `durationMinutes`, then " · " and `tagline`; the tagline part is left out when it is empty |
| Step 1 render | price text | `formatPrice` with `Intl.NumberFormat("en-IN", currency INR)` |
| Step 1 render | "Read the service terms" link target | the existing `/terms` route |
| Shell | "1/4", "2/4", "Step 1 of 4" and the filled segments | the current step number (a constant per step) and the total of 4, filled into the `{step}` and `{total}` tokens of the snippets |
| Shell | Back target | step 1: `/`; step 2: `/book?session=<id>` |
| Step 2 render | heading and crisis notice | the existing `h1` (moved to a snippet) and the existing `CrisisNotice` |
| Step 2 render | hidden `sessionTypeId` | the validated `session` address value |
| Step 2 render | session error line | `fieldErrors.session` from the action, with a link to `/book` |
| Step 2 render | slot list | `generateSlots(now, SessionType.durationMinutes)` for the validated session (spec 0004) |
| `startBooking` | session, price, GST snapshot, Order amount | the `SessionType` row found by the hidden `sessionTypeId`; amount is `priceIncludingGst` of that row |
| Seed | the two rows | the launch values table above |

**Key invariants**:
- The browser never supplies a price, a length or a name. It supplies only a session id, and the server reads everything else from that row.
- The price shown on a card equals the Razorpay Order amount and `Payment.amountInPaise` (one function).
- `ensureSessionTypes` never overwrites an existing row.
- Every visitor facing phrase comes from `snippets.ts` as a plain string (tokens such as `{hours}` are filled at render); no string of this copy lives in a component and no function lives in the content module.
- `Booking.priceInPaise` and `gstRatePercent` are the session type's price before GST and its rate at booking time; `Payment.amountInPaise` is the total charged (`priceIncludingGst`). No refund or report maths may treat `Booking.priceInPaise` as the amount paid.

**Security model**:
Public pages, no sign in, no personal data. The `session` value is validated as a uuid before it reaches a query and is otherwise ignored. A rejected or invalid value creates nothing. The reassurance lines ("Never recorded", the refund rule) are promises to a visitor: they are draft copy until a person marks the legal documents as reviewed, and "Never recorded" must stay true of how Meet is used. No new compliance scope beyond spec 0005 (DPDP minimisation: step 1 stores nothing).

**Configuration required**:
None. No new environment variable and no new credential.

**Critical test scenarios** (each maps to an acceptance criterion in ## Requirements):
- Happy path: open `/book`, pick "A longer conversation", press "Choose a time", land on step 2 with 60 minute slots and "2/4", verifies **AC-1**, **AC-3**, **AC-5**.
- Failure case: press "Choose a time" with nothing picked and see the alert, then open `/book?session=not-a-uuid` and see the "not available" message, verifies **AC-2**, **AC-4**.
- Failure case: post a booking with a missing or not bookable `sessionTypeId` and get `fieldErrors.session` with no hold, order or payment row, verifies **AC-5**.
- Failure case: set every session type to not bookable and open `/book`, verifies **AC-10**.
- Money: for several GST rates and prices, the card price equals the Order amount; at launch values the cards read ₹900 and ₹1,600, verifies **AC-6**.
- Data: `ensureSessionTypes` on an empty database, on one with the old row, and on one with an edited row (left alone), verifies **AC-7**.
- Copy: change one word of the card copy without a new version and the consent history test fails, verifies **AC-8**.
- Accessibility: axe passes on step 1 in both themes; arrow keys change the choice; Tab shows focus on every control, verifies **AC-9**.
- Privacy: no cookie and no foreign origin request on step 1, verifies **AC-11**.

## Build plan

Build approach: Tracer Bullet (from `AGENTS.md`). The first tasks stand up a thin real thread (database to server page to server action) and the rest thicken it.

- [x] 1. Add the `tagline` column (schema and migration with the guarded data fix and the guarded 60 minute insert), write `ensureSessionTypes`, call it from `prisma/seed.ts`, and add its integration test on real Postgres plus the test that the migration literals equal the launch values, satisfies **AC-7**
- [x] 2. Write `priceIncludingGst`, `formatPrice` and their unit tests, satisfies **AC-6**
- [x] 3. Add the new copy entries to `snippets.ts` as plain strings with tokens (Figma wording verbatim, refund hours from `REFUND_WINDOW_HOURS`), including the length line, progress label and step 2 heading. Do not write the `CONSENT_VERSION` bump and history entry yet (task 6 does, once all copy is final), satisfies **AC-8**
- [x] 4. The thin thread: `/book` reads `step` and `session`, renders native radios with real names and prices as a `GET` form, shows the existing form as step 2 for the chosen session, and `startBooking` and `src/booking/actions.ts` take `sessionTypeId`, use that row for slots, snapshot and the `priceIncludingGst` Order amount, and return `fieldErrors.session` (shown in the step 2 error summary with a link to `/book`); update every test that calls `startBooking` (booking tests and `src/payments/handle-razorpay-webhook.integration.test.ts`) and the "consent box on /book" tests in `e2e/legal.spec.ts`, which now start from step 1, satisfies **AC-3**, **AC-5**, **AC-6**
- [x] 5. Build `BookingShell`, `Wordmark` and the progress label, and the styled `SessionPicker` to the Figma frame (read `get_design_context` for node `3:61`, reuse `RadioCardGroup`), satisfies **AC-1**, **AC-9**
- [x] 6. Add the "Before you book" card, the three tick rows and the new tab terms link, then bump `CONSENT_VERSION` to `2026-12-22` and append the `consent-history.json` entry (the history test prints the fingerprint to use), satisfies **AC-1**, **AC-8**
- [x] 7. Add the edge cases: the no choice alert (server render first, client focus move on top), the present but bad and the empty session messages, the first value of a repeated `session`, an unknown `step`, the preselect of a single session, the not open message with a logged error, satisfies **AC-2**, **AC-4**, **AC-10**
- [x] 8. Add the tests: axe on step 1, the Playwright check from AC-12 (add it to `e2e/`, keep CI seeding, include a run with JavaScript disabled), the privacy check with the Sentry exclusion, and run the word rule and history guards, satisfies **AC-9**, **AC-11**, **AC-12**
- [x] 9. Compare against the Figma screenshot at 375px and 1280px in light and dark, then run `pnpm migrate:diff`, satisfies **AC-1**, **AC-7**, **AC-9**

Before writing any Next.js code, read the matching guide in `node_modules/next/dist/docs/` (this repo's Next.js version has breaking changes, per `AGENTS.md`), in particular how `searchParams` reaches a server page.

## Consequences

**Positive**:
- The visitor's place survives back, refresh and no scripts, with no stored state and no cookie.
- Names, taglines, lengths and prices come from one table that admin (item 23) can edit later, and every word of reassurance sits in the legal content module with its version guard.
- The price shown and the amount charged come from one function, which removes a latent gap (see Follow-up).

**Negative**:
- The legal guard needs a new `CONSENT_VERSION`, so anyone with `/book` already open is told the terms were updated and must tick again. This is expected and harmless.
- The placeholder step 2 is a throwaway shape: items 10 to 12 will split the existing form, so the `step=time` handling will be reworked.
- The step 1 cards cannot reuse the existing `RadioCardGroup` (Radix, button based), so `SessionPicker` is a second, native radio card style that must be kept visually in step with it.
- The hint "60 minutes means you won't feel rushed" names a length in copy. If admin changes the lengths, that sentence can go stale.
- Re-seeding never updates a changed price, by design. A wrong seeded price on an existing database is fixed by the migration (if untouched) or by hand.

## Follow-up

- [ ] `startBooking` today charges `priceInPaise` without GST. Task 4 changes the Order amount to `priceIncludingGst`, which is identical while GST is 0. This is a change on the money path, so the existing payment tests must stay green and the amount cases must be added.
- [ ] Confirm during build that no refund or report maths reads `Booking.priceInPaise` as the amount paid (the refund code reads `Refund.amountInPaise`, but check).
- [ ] Items 10 to 12 (steps 2 to 4) replace the placeholder step 2. They should reuse `BookingShell`, `priceIncludingGst` and the `session` address value. Step 4's order summary ("Includes GST where applicable") should call `priceIncludingGst`.
- [ ] The Figma file has phone frames only. Ask the designer whether desktop wants anything other than the same centred column.
- [ ] The "Before you book" and tick row copy is draft until legal review (spec 0005 draft banner and launch guard apply to the documents, not to these snippets). Decide whether the launch guard should also block on these lines.
- [ ] Spec 0004 describes `startBooking` taking no session input. A `/sync` or a short edit should note the new `sessionTypeId` input.
- [ ] Scope item 9 should be moved to the ready to build shape and, once built, item 5's "Deployed preview and proof" is still the open piece of slice 1 (parked, see the preview deploy note).
