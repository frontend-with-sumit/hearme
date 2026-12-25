# 0007. Booking step 2: choose a date and time: decision record

## Context

> ⚠️ Premise note: Scope item 10 says "a hold is taken on selection". Spec 0004 (AC-3) says a booking row is created with its encrypted name and email in one insert, and those are only collected in step 3. A hold at selection would need a booking without contact details, which breaks that rule and lets anyone browsing lock slots for the whole hold time. The right framing is that step 2 checks and carries the time, and the one real hold is taken when details are submitted. You chose this, so the scope line needs rewording (see Follow-up in `index.md`).

This is an enhancement of the throwaway slot generator from spec 0004, which offers 5 days at 10:00 and 15:00 IST and ignores `AvailabilitySettings` except for the hold length and buffer. Step 1 (spec 0006) already built the shell, the address driven flow and the placeholder step 2 that this replaces. The database already holds the singleton `AvailabilitySettings` row (`weeklyHours`, `blockedDates`, buffer, minimum notice, booking window, `maxPerDay`), but `weeklyHours` is an empty object in the seed and its shape was never defined, and nothing reads it. The booking table already enforces no double booking through an exclusion constraint on a range padded by half the buffer on each side.

The visitor can be anywhere, so times must show in their zone, while her rules are in IST. The product promise is privacy first with no accounts: step 1 stores nothing and sets no cookie, and step 2 should keep that. A public page that computes availability on every request must not read any personal data, and must not reveal why a time is missing (her calendar or other clients). The design source is the Figma frame "2 · Date & time" (node `4:166`), phone width only.

Compliance scope: DPDP minimisation (spec 0005). Step 2 collects and stores nothing, so there is no new scope.

## Options considered

### Option 1: One pure availability function, server rendered calendar from the address, hold at step 3

One pure function computes open starts from the settings, the window's bookings and the clock. The page renders the calendar and times on the server from `GET` parameters (links and a native form), and `startBooking` re checks with the same function. The hold is taken at step 3 submit.

**Pros**:
- Page and action cannot drift; the function is easy to test with a fixed clock.
- Works without scripts, with back, refresh and shared links, and stores nothing.
- No empty booking rows; browsing never blocks a slot.

**Cons**:
- The slot can be lost between step 2 and step 3.
- Each day change reloads the page.

### Option 2: Hold at selection in step 2

Choosing a time creates the `HELD` booking at once, and later steps fill in details.

**Pros**:
- The visitor knows the time is theirs from the moment they pick it.

**Cons**:
- Needs a booking row with no name or email, a change to the spec 0004 invariant, and a clean up path for abandoned rows.
- Anyone clicking around can lock slots for the hold length, with no rate limit yet.

### Option 3: Client side calendar fetching slots from an API route

The calendar and times are a client component that asks an API for each month and day.

**Pros**:
- Instant day changes and a smoother feel.

**Cons**:
- Needs scripts, a client bundle and a new public endpoint to protect.
- Breaks the no script, address as state pattern set by step 1, and loses refresh and share behaviour unless rebuilt.

### Option 4: Also read Google free/busy now

Hide times that clash with her Google Calendar in this step.

**Pros**:
- Her real busy time is respected from day one.

**Cons**:
- Pulls item 13 (connection, token use, failure rule) and part of item 22 forward, needs a connected Google account on every preview, and adds a live external call to a public page.

## Rationale

Option 1 fits the forces (basis: spec 0006 address pattern, spec 0004 AC-3, spec 0002 exclusion constraint). The privacy promise and spec 0004's invariant (a booking never exists without contact details) rule out Option 2 without a schema and invariant change that nobody asked for, and a hold with no rate limit in place would let one visitor lock her whole week. The no script address pattern from step 1 is already proven and tested, which makes Option 3 a step backwards for a small team, and a server rendered page keeps availability logic in one place, on the server, where it can be checked again by the action. Reading Google now (Option 4) is the right end state but belongs to items 13 and 22; the pure function takes busy blocks as an input, so adding them later changes one call site and no screen.

The stronger reason for a single pure function is the failure mode: a calendar that offers a time the action refuses is the most visible bug this step can have, and a shared function with a fixed clock makes that class of bug a unit test. The database constraint stays the real guard, so a bug in the function can show a wrong time but can never double book.

Two smaller calls were mine to make. The 30 minute start grid (chosen by you) plus the half buffer rule means the buffer is felt as the next grid time that clears it, so the rule is defined once, in the hold's padding function, and reused. Day cells are 44px, not Figma's 42px, because the project rule for touch targets is stricter than the frame; this is recorded as a deliberate difference so the compare step does not flag it as a mistake.

## References

**Project sources**:
- `AGENTS.md`: Tracer Bullet build approach, functional and immutable rules, typed `Result` returns, 44px touch targets.
- Spec 0002 (data model): `AvailabilitySettings` columns, the padded `blockedRange` exclusion constraint, `maxPerDay` enforced in the application (AC-11).
- Spec 0004 (core booking thread): the hold's single insert with encrypted details (AC-2, AC-3), the throwaway slot generator it replaces.
- Spec 0006 (step 1): the address as state, native `GET` forms, the no choice alert pattern, snippets and consent version guard.
- Spec 0005 (legal content): the snippets module, the word rule, the consent history guard.
- `src/shared/booking.ts` (`blockedRangeFor`), `src/booking/start-booking.ts`, `src/booking/no-choice-guard.tsx`.

**Practices & standards**:
- Functional core, imperative shell: a pure decision function with injected time and data.
- Progressive enhancement: the page works as links and a form before any script runs.
- Database constraints as the final authority for invariants the application also checks.
- WCAG 2.2 AA target size and non colour state cues.
- Data minimisation (DPDP): read only the columns the decision needs.
