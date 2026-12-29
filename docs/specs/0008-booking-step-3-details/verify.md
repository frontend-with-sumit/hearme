# Verify: booking step 3 details · spec 0008 · updated 2026-12-29

_Steps derived from spec 0008 acceptance criteria. `/check verify` runs these; `/test` locks the durable ones._

Setup for the browser steps: a Postgres the app can reach (a Docker Postgres on localhost works, because the app uses plain `pg` for local hosts), migrated and seeded (`pnpm exec prisma migrate deploy`, `pnpm exec prisma db seed`), with fake Razorpay keys so nothing real is ever called. Then `pnpm build` and `pnpm start`. Locally the rate limit uses the in memory store, so no Upstash is needed. Each submit counts against 5 per 10 minutes for one address, so vary the address with `x-forwarded-for` (a browser extension, or use curl) or restart the server between rounds. Use a new email for every successful submit, because only one live hold is allowed per email.

Known gap, not a step to pass: without scripts a failed post does not show its errors or kept values (AC-9, recorded in the spec's Follow-up). Steps that need it are marked "known gap".

## UI / manual

- [x] From `/book` pick a session and a time, press Continue → step 3 shows one `h1` "Just two things.", "3/4" with three filled segments, a green pill with the time, for example "Thu 8 Oct · 4:30–5:30 PM IST · 60 min", the Back link, and the crisis notice below the form → AC-1, AC-11
- [x] Set the browser time zone to another zone, open step 3 → the pill gains a second line with the time in that zone → AC-1
- [ ] Compare step 3 with Figma frame `4:233` at 375px, light and dark → heading, pill, fields, help text, the amber note warning, the counter, two 22px boxes and a 54px "Continue to payment" button match → AC-1
- [x] Check the page at 375px and 1280px, light and dark → no horizontal scroll, nothing cut off, the amber warning text is readable → AC-12
- [ ] Press Tab through the page → focus order is name, email, phone link, note, both boxes, button; every control shows a visible focus ring; Space on the phone link opens it and shows a phone field; each target is at least 44px tall → AC-12
- [ ] Screen reader or the accessibility tree → name and email read as "Required", the note as "Optional", help text is announced with its field, and the boxes are real checkboxes → AC-2, AC-12
- [x] Press the button with everything empty → a red message "Please check the highlighted fields." takes focus and links to the first problem; each field shows its own error; both boxes are marked invalid → AC-2, AC-3, AC-12
- [x] Type a bad email and a bad phone (for example `12`), tick nothing, submit → each error shows, and the name, email and phone you typed are still filled in → AC-2, AC-9
- [x] Type 281 characters in the note → the counter reads "281 / 280" and shows as over; type an emoji and see it count as one character; near 20 characters from the limit the counter is announced → AC-2, AC-12
- [x] Fill every field, tick both boxes, submit → you land on `/booking/<token>?pay=1` ("Almost there"); the address holds no name, email, phone or note → AC-4, AC-10
- [x] On the pay page press "Change your details" → step 3 opens with the same time, `hold=` in the address, and the time still shown as open; change the name and submit → same `joinToken`, same expiry, no second booking → AC-5, AC-6
- [x] From the pay page go to step 2, pick a different time, finish step 3 → a new hold, and the earlier hold shows as cancelled → AC-6
- [x] Open step 3 with `hold=` set to a paid booking's token → you are sent to its status page with "This booking is already paid for." → AC-6
- [x] Open step 3 with `hold=garbage`, `slot=garbage`, a missing `slot` and a bad `session` → each falls back to step 2 or step 1 with a calm message, never an error page → AC-1, AC-5
- [x] Submit a time that was just taken by another hold → "That time was just taken. Please choose another." with a link to step 2; nothing is written → AC-5
- [x] Submit six valid forms from one address inside 10 minutes → the sixth shows "We're getting a lot of requests…" and writes nothing; invalid submits do not count → AC-8
- [x] Submit a second hold with the same email while the first is live → "We can't hold a time for you right now…" (same message as the total cap) → AC-8
- [x] Turn scripts off in the browser and submit valid details → you reach `/booking/<token>`; the pay page shows "Loading…" because it needs scripts → AC-9, AC-7
- [ ] Turn scripts off and submit invalid details → known gap: no errors or kept values show (see the top of this file) → AC-9
- [x] View source, the Network tab and cookies on step 3 → no third party script, no request to another origin, no cookie set → AC-10
- [x] Response headers for `/book` and `/booking/<token>` → `Cache-Control: no-store` and `Referrer-Policy: strict-origin` → AC-10

## Commands

- [x] `pnpm typecheck && pnpm lint` → both pass → AC-13
- [x] `pnpm exec vitest run` without a database → all pass, including `consent-history.test.ts`, `word-rule.test.ts`, `launch-guard.test.ts`, `summary-line.test.ts`, `details-input.test.ts` and the rate limiter tests → AC-3, AC-8, AC-11, AC-13
- [x] `TEST_DATABASE_URL=<local postgres> pnpm exec vitest run` → all pass, including `start-booking.integration.test.ts` (update in place, expired hold, different time, unknown token, caps), `start-payment.integration.test.ts` and `confirm-flow.integration.test.ts` → AC-4, AC-5, AC-6, AC-7, AC-8, AC-13
- [ ] Change one word in `src/legal/content/snippets.ts` without a new version, run `pnpm exec vitest run src/legal` → `consent-history.test.ts` fails and prints the version and fingerprint line to add; undo → AC-3, AC-11
- [ ] `pnpm migrate:diff` against a migrated database → "No difference detected", exit 0 → AC-4
- [x] `RAZORPAY_KEY_ID=rzp_live_x pnpm build` → fails at `prebuild`, and the blockers include the note erasure job (item 17); with `rzp_test_` keys it warns and builds → AC-11
- [x] `pnpm build` then `pnpm test:e2e` with the database seeded → `e2e/book-step-three.spec.ts` passes with one skipped test (the known gap), and `legal.spec.ts`, `book-step-one.spec.ts`, `book-step-two.spec.ts` pass → AC-9, AC-12, AC-13
- [x] `pnpm privacy:check "<the name>" "<the email>" "<the phone digits>" "<a few words from the note>"` after a real submit → "Privacy scan passed: no plaintext found in any table" → AC-10
- [x] `psql` the `Booking` row of a fresh hold → `clientName`, `clientEmail`, `clientPhone` and `note` are JSON envelopes, `clientPhone` and `note` are SQL NULL when left empty, and there is no `Payment` row until the pay page is opened → AC-4
- [ ] Open the pay page twice, then count `Payment` rows for that booking → exactly one; an expired hold gives "not payable", not an order → AC-7
- [x] Server logs after a submit → lines carry field names and booking ids only, never a name, email, phone, note or IP → AC-10
- [x] `git diff main -- src/shared/env.ts` → the only additions are the Upstash entries (`UPSTASH_REDIS_REST_*` or `KV_REST_API_*`) and `onVercel` → AC-8

## Preview deployment

- [ ] Open the Vercel preview of this branch `/book` → it loads (200) with the two headers above → AC-10
- [ ] Remove `KV_REST_API_URL` from a scratch preview and redeploy → the build or boot fails loudly naming the missing value, then restore it → AC-8
- [ ] Do not submit a booking on the preview with the real Razorpay test keys.

## Value sourcing (one step per row of the spec's table)

- [ ] The time and length on the pill → change `slot` or `session` in the address and see the pill follow them
- [ ] The IST line → change `tz` and see the extra line appear and disappear
- [x] A closed time → set `slot` to a time that is not open and see step 2 with the "no longer available" message
- [x] The consent version → `psql` `Booking.consentVersion` equals `CONSENT_VERSION` after a submit; the browser bundle does not contain the legal text
- [ ] The hold token field → with `hold=<token>` in the address the form carries a hidden `holdToken`; with a bad value it does not
- [ ] The cleaned phone → submit `+91 98765-43210` and decrypt it (test helper) to `+919876543210`
- [ ] The rate limit key → a different `x-forwarded-for` gets its own allowance; no header locally shares the key `unknown`
- [ ] The hold caps → the counts come from `HELD` bookings with an unexpired hold; an expired hold stops counting
