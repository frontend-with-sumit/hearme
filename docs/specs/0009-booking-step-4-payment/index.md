# 0009. Booking step 4: the payment screen

**Date**: 2026-12-30
**Status**: In Progress

## Summary

This designs the fourth and last screen of the booking flow, the one where a visitor sees what they are about to pay for and pays. The payment pipe itself already works (the order, the Razorpay window, the verified webhook that confirms a booking, the automatic refund of a late payment), so this spec adds the real screen from your Figma frame: a live hold countdown, an order summary with the price, the GST and the total, a Pay button that opens Razorpay only when pressed, and clear states for a failed payment and an ended hold. It lives on the page that already exists, `/booking/<token>`, and needs no database change.

## Requirements

**User stories**:
- As a visitor, I want to see the time, the price with its GST and how long my time is held before I pay, so that I pay knowing exactly what I am agreeing to.
- As a visitor, I want a failed payment to tell me so and let me try again while my time is still held, so that one declined card does not lose my slot.
- As the listener, I want the Pay button to close shortly before the hold ends, so that a slow bank payment does not land after the time is released and need a refund.
- As the engineer, I want the browser never to confirm a booking and no personal data to leak through the page, so that the webhook stays the only thing that confirms and the privacy promise holds.

**Acceptance criteria** (the contract, each criterion is IDed and independently checkable):
- **AC-1**: For a `HELD` booking with a live hold, `/booking/<token>` shows the Figma frame `4:281` at 375px: the shell with a Back arrow, the logo and "4/4" with four filled segments; one `h1` "Last step."; the hold timer card; the order summary card; the secure checkout row; and a footer with the Pay button and the refund line. The Pay button names the total, for example "Pay ₹1,600". The crisis notice stays below as on the other booking pages. The same page keeps showing the other states (AC-9).
- **AC-2**: The order summary rows and where they come from: **Session** is the booking's session type name; **When** is the booked time in IST, with a second line in the visitor's zone when it differs; **For** is the visitor's first name (AC-10); then **Price** is the price before GST stored on the booking, **GST** is the GST at the rate stored on the booking (with the rate in the label, for example "GST (18%)"), and **Total** is the two added, worked out by the one existing price function (`priceIncludingGst`). The total shown is always the amount of the Razorpay order: when an order exists the page shows the stored `Payment.amountInPaise` of the payment row that carries the `razorpayOrderId` for this booking (not a refund or any other row), and the two can never differ. Amounts are formatted `en-IN`; when any of the price, the GST or the total has paise, all three lines and the Pay label show two decimals.
- **AC-3**: The hold timer card reads "We're holding {time} for you for {m:ss} more. If you don't finish, it's released and you're not charged." with `{time}` the booked start in IST. The time left is worked out once, on the server, as whole milliseconds from the database clock (`now()` in the same query that reads `holdExpiresAt`), and the m:ss rounds up so the display never shows 0:00 before the hold has ended. Between server numbers the browser counts down with a monotonic clock (`performance.now`), never by comparing the visitor's own clock with `holdExpiresAt`. Because a monotonic clock can pause while a device sleeps, the page asks the server again when the tab becomes visible (`visibilitychange`, `pageshow`) and on a named interval (every 30 seconds while waiting), and the browser takes each fresh number. The shown time ticks every second as a visual only; a screen reader gets the fixed sentence plus announcements (AC-12).
- **AC-4**: The Pay button closes when 60 seconds or fewer are left (`remainingMs <= 60000`, one named constant). From then the button is disabled and a message says "There isn't enough time left to pay safely." with a link to pick another time (step 2, same session and zone). The browser closes Pay at 62 seconds, a 2 second margin so a press that lands near the cutoff is rarely refused. The server enforces the real cutoff: every press calls `startPaymentAction`, including when an order already exists, and the action refuses a hold with 60 seconds or fewer left, or ended, with its own code `PAY_CUTOFF` (so the visitor sees the "not enough time" message and not the generic retry message) and creates no order. On success the action returns the order id and the seconds left by the database clock, and the launcher uses that number for the Razorpay `timeout` and to reset the countdown. A Razorpay window already open when the cutoff passes is not closed.
- **AC-5**: The view is chosen from `holdExpiresAt` against the database clock, never from `status` (a hold that has run out stays `HELD` until the deferred sweep exists). A first load with 60 seconds or fewer left renders the closed view directly, and with zero or less renders the hold ended view; neither loads the Razorpay script. When the countdown reaches zero in the browser the same page swaps in place, with no reload, to the hold ended view: the Pay button and the timer disappear, the existing hold ended message shows, and a link offers another time. The view only moves forward (waiting, then pay closed, then hold ended, processing or confirmed): a fresh server number never takes the browser back, a refresh never unmounts the launcher or clears a failure message that is showing, and the page keeps refreshing as today so a payment made just before the hold ended, or on another device, still lands as a confirmation or a refund notice.
- **AC-6**: The Razorpay script and window load and open only when the visitor presses Pay. Arriving on the page, including from step 3, loads nothing from Razorpay and opens nothing: step 3 redirects to `/booking/<token>` with no `?pay=1`, and a stray `?pay=1` is ignored. The first press loads the script, then opens the window, so the button shows a loading state meanwhile; there is no "disabled until ready" state. If the script fails to load (an error, an ad blocker, or no load within 10 seconds) the page shows "Payment couldn't load. Check your connection and try again." with a retry. The Razorpay order is created on a press the first time and reused after, as in spec 0008 AC-7, and `startPaymentAction` locks the booking row (`SELECT ... FOR UPDATE`) before it looks for an existing payment, so two tabs or a double press create one order. The browser success callback only navigates to `?paid=1` and never confirms (spec 0004 AC-5).
- **AC-7**: Razorpay's `payment.failed` event fires while its window stays open and lets the visitor retry inside it. The page keeps the failure in memory and leaves the window alone; when the window is dismissed it shows and announces "That payment didn't go through. You can try again before the time runs out.", with the hold and the order unchanged and Pay enabled for the same order. Several failures show one message, and a later success in the same window drops it. Closing the window without any failure silently returns the button to normal. If the order cannot be created, the existing retry message shows. A failure event never changes a booking, only the webhook does.
- **AC-8**: A rejected call to `startPaymentAction` (network failure or server crash) behaves like a refusal: the button stops loading, the retry message shows and the page refreshes (shipped in spec 0008; kept and covered here).
- **AC-9**: The processing, hold ended and not booked views, and today's confirmed view, keep their current copy and logic and are shown inside the same shell with the "4/4" header, composed from the design system because Figma has no frames for them. The confirmed view stays as it is until the confirmed screen (scope item 14) replaces it. The "Change your details" text link is removed: the Back arrow goes to step 3 with the same hold (`hold=<token>`), filled in and the time still shown as open, as that link did. A resubmit from step 3 with the hold updates the details of the same booking only: it keeps the booking id, the token, `holdExpiresAt` and the payment row, does not extend the hold, does not count against the hold cap (spec 0008 AC-8), and redirects to the same `/booking/<token>`.
- **AC-10**: The first name is the first word of the stored name, trimmed and cut at 40 characters, or the whole name (cut the same way) when that first word is one letter or ends in a full stop (an initial); it is read and decrypted on the server only when the page renders the waiting for payment state. It is never in the address, a client component's props, a log line, the page title or any other state of the page, and the email, phone and note are never read by this page. The page keeps `Cache-Control: no-store` and `Referrer-Policy: strict-origin`. Nothing about the visitor is passed to Razorpay: no prefill, and the order notes stay free of personal data (spec 0004 AC-3). Error and replay tools follow the same rule: no session replay on `/booking/*`, and no render context or breadcrumb carrying the name; a test proves it.
- **AC-11**: Without scripts the page still renders the summary, the Back link and the "Payment needs JavaScript" notice. The timer card shows the end of the hold as a clock time ("held until 14:32 IST") instead of a countdown that would look frozen, and there is no meta refresh; nothing breaks and nothing pretends to work.
- **AC-12**: The screen meets WCAG 2.2 AA: one `h1`; the Pay button and the links are at least 44px; every control has a visible focus ring and works by keyboard; the ticking number is hidden from assistive technology and a polite status announces the time left at 2 minutes, at the 1 minute cutoff and when the hold ends, and those are the only time announcements (each only when its moment is crossed: a page that loads with less than 2 minutes left announces nothing until the cutoff, and if a sleep skips a moment only the latest one passed is announced); contrast holds in light and dark; no horizontal scroll at 375px or 1280px; the failure message is announced when it appears.
- **AC-13**: Every visitor facing phrase on the screen is a named plain string in `src/legal/content/snippets.ts` with the Figma wording as draft copy, tokens filled at render, including the refund line, whose hours come from the booking's own `CancellationPolicy.rules.fullRefundUntilHoursBefore` (not a number typed in the component). Because the snippets are part of the legal text fingerprint, the build bumps `CONSENT_VERSION` and adds its entry to `consent-history.json`. A booking already held keeps the consent version it was stored with (`Booking.consentVersion`), so a bump partway through the flow never changes what a visitor agreed to.
- **AC-14**: Tests cover: the pure pay window rules (seconds left, the 60 second cutoff, the m:ss text, the announcement moments); the money lines (price, GST and total equal the order amount, a rounding case); `startPaymentAction` refusing at the cutoff and at expiry and still reusing one order; the page rendering each state and the name only in the waiting state; the launcher with a fake Razorpay (press opens it once, no auto open, a failure event shows the message and allows a retry, a rejected action recovers); the rules the cross check named (the boundary at exactly 60 seconds and zero, a first load at the cutoff and past zero, a sleeping tab refreshed on becoming visible, a script that fails to load, a double press creating one order, a second captured payment on one booking refunded automatically, and the privacy test for error tools); and a Playwright run, with the Razorpay script replaced by a fake, that reaches the screen from step 3, sets `holdExpiresAt` to 65 seconds ahead through a test only seed helper (a real 10 minute hold cannot be waited out), then watches the cutoff and the swap to the hold ended view. There is no Prisma migration: `prisma migrate diff` is empty.

## Decision

**Chosen option**: Option 1: Build the Figma payment screen on the existing `/booking/<token>` page and the existing payment pipe.

The waiting for payment state of the page that already shows processing and confirmed becomes the real step 4 screen, with a server computed countdown, an order summary that always equals the order amount, a Pay button that loads and opens Razorpay only on press and closes 60 seconds before the hold ends, and a failure path that keeps the hold; the webhook stays the only thing that confirms a booking.

**Implementation skills**: `vercel-react-best-practices` (`vercel-labs/agent-skills`, `.agents/skills/vercel-react-best-practices/`) · `razorpay-webhooks` (`hookdeck/webhook-skills`, `.agents/skills/razorpay-webhooks/`) · `shadcn` (`shadcn-ui/ui`, `.agents/skills/shadcn/`) · `tailwind-design-system` (`wshobson/agents`, `.agents/skills/tailwind-design-system/`) · `playwright-cli` (`microsoft/playwright-cli`, `.agents/skills/playwright-cli/`)

**Design source**: Figma file `HpHZNlRSHt2aec0CflECzs` ("HearMe UI"), page "Booking flow", frame "4 · Payment (slot on hold)" (node `4:281`), the same file steps 1 to 3 were built from. The processing, hold ended and not booked views have no frame and are composed from the design system.

**Amendments to earlier specs** (recorded here, applied as a Follow up):
- Spec 0004 AC-13 says the status page shows the state "without showing the name or email". This spec lets the waiting for payment state show the first name (AC-10), at the engineer's choice; every other state, and the email, phone and note, stay out of the page.
- Spec 0004 AC-5 and spec 0008 AC-7 load the Razorpay script on arrival and open the window with `?pay=1`. This spec loads the script and opens the window only on a press (AC-6).
- Spec 0004 AC-5 sets the Razorpay window `timeout` to the seconds left on the hold; that stays, with the Pay button closing 60 seconds earlier (AC-4).

## Rationale

Reasoning and options: see [rationale.md](rationale.md).

## Feature design

**Data model sketch**: No schema change. The screen reads existing columns:

| Entity | Fields this screen reads |
|---|---|
| `Booking` | `status`, `holdExpiresAt`, `timeRange` (start), `timeZone`, `priceInPaise` (before GST), `gstRatePercent`, `sessionTypeId`, `cancellationPolicyId`, `clientName` (envelope, waiting state only) |
| `SessionType` | `name` |
| `CancellationPolicy` | `rules.fullRefundUntilHoursBefore`, read through the booking's own `cancellationPolicyId` |
| `Payment` | `razorpayOrderId`, `amountInPaise` (the row carrying the order id, when an order exists) |

**State transitions**: the booking states are unchanged (`HELD` then `CONFIRMED`, `EXPIRED` or `CANCELLED`, spec 0004). The page adds only view states, all derived and never stored: `AWAITING_PAYMENT` (more than 60 seconds left) has a closed sub state `PAY_CLOSED` (60 seconds or fewer, derived from the same seconds left), then the browser swaps to `HOLD_ENDED` at zero. `PROCESSING`, `CONFIRMED` and `NOT_BOOKED` are as in spec 0004.

**API surface**:
| Surface | Kind | Key inputs | Key outputs | Auth | Key errors |
|---|---|---|---|---|---|
| `/booking/<joinToken>` | page, per request | `joinToken` in the path; `paid` flag in the query | the view for the booking's state; in the waiting state the summary, the first name and the seconds left | the unguessable token is the capability | 404 for an unknown token |
| `startPaymentAction(joinToken)` | server action, called on every press | `joinToken` | the Razorpay order id (created once under a row lock, reused after) and the seconds left | the token | `NOT_PAYABLE` (not held or already ended), `PAY_CUTOFF` (60 seconds or fewer left), `PAYMENT_UNAVAILABLE` |
| Razorpay checkout (browser) | third party window | order id, key id, `timeout` = seconds left | success callback, `payment.failed`, dismiss | Razorpay | none the page trusts |

**Value sourcing** (every value each action produces, computes, or displays names where it comes from):
| Action | Value produced / displayed | Source |
|---|---|---|
| Page render | session name | `SessionType.name` through `Booking.sessionTypeId` |
| Page render | the time in IST and in the visitor's zone | the booking's `timeRange` start, formatted in `Asia/Kolkata` and in `Booking.timeZone` |
| Page render | the first name | `Booking.clientName` decrypted with the booking id and field name, waiting state only (AC-10) |
| Page render | price before GST | `Booking.priceInPaise` |
| Page render | GST amount and the rate in its label | `Booking.gstRatePercent`, amount = total minus price |
| Page render | total | `priceIncludingGst(priceInPaise, gstRatePercent)`, or `Payment.amountInPaise` when an order exists (equal by construction) |
| Page render | milliseconds left and the view | `Booking.holdExpiresAt` minus `now()` read in the same query, passed to the browser as a number; the view follows it, not `status` |
| Page render | the first name's short form | the first word of the decrypted `clientName`, or the whole name when that word is an initial, cut at 40 characters |
| Page render | the clock time in the no script timer card | `Booking.holdExpiresAt` formatted in `Asia/Kolkata` |
| Page render | the hours in the refund line | `CancellationPolicy.rules.fullRefundUntilHoursBefore` of the booking's own policy |
| Page render | the Back and "pick another time" links | the booking's `sessionTypeId`, start and `timeZone`, and the join token as `hold`, through `bookHref` (spec 0007) |
| Browser countdown | the visible m:ss and the cutoff moment | seconds left at render, counted with `performance.now` |
| Browser countdown | the announcement moments | fixed constants: 120 and 60 seconds left, and zero |
| `startPaymentAction` | refusal at the cutoff, as `PAY_CUTOFF` | `Booking.holdExpiresAt` against the database clock, with the named cutoff constant (60 seconds) |
| `startPaymentAction` | the order amount | `priceIncludingGst` as today, unchanged |
| `startPaymentAction` | the seconds left it returns | `Booking.holdExpiresAt` minus the database `now()` at the press |
| Launcher | Razorpay `timeout` and the reset countdown | the seconds left the action returns, not a value counted in the browser |
| Launcher | the failure message | the `payment.failed` event, text from `snippets` |

**Key invariants**:
- The total shown equals the amount of the Razorpay order, from one function.
- Only the verified webhook confirms a booking; the page, the success callback and the failure event never change one.
- The first name appears only in the waiting for payment state and only on the server's output.
- The Pay button is never enabled with 60 seconds or fewer left, in the browser or on the server; the server number, not the browser's, sets the Razorpay `timeout`.
- One booking has one Razorpay order, even for two tabs or a double press.
- A hold ends only by the database clock; the browser countdown is a display, never the authority.

**Security model**: The unguessable join token is the capability, as on the status page; anyone holding the link can see the session, time, price and first name in the waiting state, and cannot change anything except pay. PCI scope stays minimal because card details are entered only in Razorpay's hosted window and never touch HearMe (AC-10). Personal data under the DPDP Act: the page reads one encrypted field (the name), never logs it and sends nothing about the visitor to Razorpay. The Razorpay script loads only on the first press of Pay, so a third party script never runs on the page while the first name and the capability token are in it, and Razorpay sees the visitor's address only once they choose to pay.

**Configuration required**: none new. The existing `RAZORPAY_KEY_ID` and secrets are used; `CONSENT_VERSION` is bumped (AC-13).

**Critical test scenarios** (each maps to an acceptance criterion in ## Requirements):
- Happy path: step 3, the Back arrow and the Pay screen render the right session, time, first name, price, GST and total; pressing Pay opens the fake Razorpay once; a success navigates to `?paid=1` and the status shows processing, verifies **AC-1**, **AC-2**, **AC-6**.
- Total equals order: a price that rounds (for example a 999 paise price at 18%) shows the same total as the order amount, verifies **AC-2**.
- Cutoff: at 61 seconds Pay is enabled, at 60 it is disabled with the message and `startPaymentAction` refuses, verifies **AC-4**.
- Zero: the countdown reaching zero swaps to the hold ended view without a reload, verifies **AC-5**.
- Failure: a `payment.failed` event shows the message, keeps the order and re enables Pay; a dismiss returns the button to normal; a rejected action recovers, verifies **AC-7**, **AC-8**.
- No auto open: arriving with `?pay=1` does not open the window, verifies **AC-6**.
- Privacy: the name is absent from the title, the address, the processing, hold ended and not booked views, and the HTML of any state but waiting; the headers are set, verifies **AC-10**.
- Skewed clock: a browser clock hours off does not change the timer, verifies **AC-3**.
- No scripts: the summary and notice render, the Back link works, verifies **AC-11**.
- Accessibility: axe in light and dark, the focus order, the announcement moments, verifies **AC-12**.
- Copy and version: changing a snippet without a new version fails the history guard; the refund hours follow the booking's policy, verifies **AC-13**.

## Build plan

Ordered as Tracer Bullet slices (the project's approach). The thin thread through payment already runs, so the slices first make the screen real on it, then thicken the countdown, the failure path and the other states. No migration is needed.

1. **The pure pieces and the copy.** The pay window rules (seconds left, the 60 second constant, the m:ss text, the announcement moments), the money lines from the one price function, every new snippet with the Figma wording as draft copy, the `CONSENT_VERSION` bump and its history entry, with unit tests, satisfies **AC-2**, **AC-3**, **AC-4**, **AC-13**, **AC-14**
2. **The screen on real data.** The page loads the session name, the policy hours and the order amount (when an order exists), decrypts the first name only in the waiting state, and renders the Figma frame (shell with Back and "4/4", `h1`, timer card with the static seconds left, order summary, secure checkout row, footer), with no scripts behaviour needed yet and no `?pay=1` from step 3, satisfies **AC-1**, **AC-2**, **AC-10**, **AC-11**
3. **Press to pay, and the failure path.** The launcher loads the script and opens Razorpay only on a press, a script that fails to load with its retry, the row lock and the order reuse in `startPaymentAction`, `payment.failed` with the message after dismiss, a dismiss and a rejected action, satisfies **AC-6**, **AC-7**, **AC-8**
4. **The live countdown and the cutoff.** The database clock number and the view chosen from it, the client countdown on a monotonic clock with the refresh on becoming visible and on the 30 second interval, the announcements, Pay closing at 62 seconds in the browser and `startPaymentAction` returning `PAY_CUTOFF` at 60 and the seconds left, and the in place swap to the hold ended view at zero, satisfies **AC-3**, **AC-4**, **AC-5**, **AC-12**
5. **The other states and the way back.** The processing, hold ended, not booked and confirmed views inside the same shell, the Back arrow to step 3 with the hold, a resubmit that keeps the booking, token, expiry and payment row, removal of the "Change your details" link, and the update of the e2e specs that used it, satisfies **AC-9**
6. **The proof.** Page tests per state, launcher tests with a fake Razorpay, a Playwright run with the script replaced by a fake and a test only seed helper that sets the hold 65 seconds out (arrive, count down, cutoff, zero, failure), axe in both themes, the privacy checks including error tools, `migrate:diff` empty, and `verify.md`, satisfies **AC-12**, **AC-14**

## Consequences

**Positive**:
- The visitor sees the price, the GST, the total and how long the time is held before paying, and a failed payment no longer dead ends.
- A late bank payment becomes rare: the button closes 60 seconds before the hold ends, so the automatic refund path is the exception.
- The countdown cannot be wrong because of the visitor's own clock.
- The screen sits on the existing page and pipe, so nothing about confirming a booking changes.

**Negative / tradeoffs**:
- The page now decrypts the first name on a link view. Anyone with the link sees the name in the waiting state, which spec 0004 deliberately avoided; the engineer chose this to match the Figma frame.
- The last 60 seconds of the 10 minute hold cannot be used to pay, and a slow payment started before the cutoff, or a UPI request approved on a phone after the window times out, can still land late and be refunded.
- The first press of Pay waits about a second for Razorpay's script to load.
- Without Razorpay prefill the visitor types their email and phone again in Razorpay's window.
- The GST lines need an exact wording and a statement that the business is GST registered before launch; the draft copy is not legal advice and joins the other draft copy awaiting legal review.

**Neutral**:
- `CONSENT_VERSION` changes because the new snippets change the legal text fingerprint.
- The `?pay=1` flag stops meaning anything and the e2e checks that relied on it change.
- The confirmed view is untouched until item 14.
- CI and local e2e runs set `PAYMENT_PROVIDER=fake`, so a press of Pay makes an order without calling Razorpay (added after the first CI run, which had only dummy keys). The env module refuses `fake` on Vercel.

## Follow-up

- [ ] Rewording of scope item 12 (owned by `/scope`): most of its "done when" (the hold, the timeout, the webhook, the refund) was built in spec 0004; this spec delivers the screen, the failure path and the cutoff.
- [ ] The processing, hold ended and not booked views have no Figma frame; ask the designer for them, and for how a failed payment and the closed Pay button should look.
- [ ] Not in this spec, by the engineer's choice of scope: a clean up for orphan Razorpay orders (the order create does not enforce the idempotency key), a sweep that marks unpaid holds `EXPIRED`, a reconciliation of payments Razorpay captured that the webhook missed, and the first end to end run of the thread on a deployed preview (spec 0004 AC-15 was never run). Enroll these as their own item before launch.
- [ ] The GST lines: confirm the wording, that the business is GST registered, and whether a GST invoice is owed (not in this spec). The draft copy, including the "UPI, card or netbanking" sentence, needs legal review (spec 0005) and a check that those methods are enabled on the Razorpay account.
- [ ] Spec 0004 AC-13 and AC-5, and spec 0008 AC-7, are amended above; a short edit or `/sync` should note it there.
- [ ] Late payments: turning off automatic capture, so the webhook captures only while the hold is live, would make a late payment a released authorisation instead of a charge followed by a refund. A larger change to the payment pipe; decide before launch whether to take it.
- [ ] The browser closes Pay at 62 seconds and the server at 60; revisit both numbers and the 30 second refresh interval with real traffic after launch.
- [ ] `razorpay-webhooks` conventions are not yet captured in `src/payments/AGENTS.md`; they belong there before the build.
- [ ] Confirm during build that the Next.js docs in `node_modules/next/dist/docs/` agree with how the per request page, the client countdown and server actions are used here (`AGENTS.md` warns this version differs from what is remembered).
