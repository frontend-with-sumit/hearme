# Verify: service terms and legal content · spec 0005 · updated 2026-12-20

_Steps derived from spec 0005 acceptance criteria. `/check verify` runs these; `/test` locks the durable ones._

Setup for the browser steps: a Postgres the app can reach (a Docker Postgres on localhost works, because the app uses plain `pg` for local hosts), migrated and seeded (`pnpm exec prisma migrate deploy`, `pnpm exec prisma db seed`), with fake Razorpay keys so nothing real is ever called. Then `pnpm build` and `pnpm start`.

## UI / manual

- [ ] Open `/terms`, `/privacy`, `/refunds`, `/crisis` → each shows one `h1`, a "Last updated" date in IST, a "Draft, not yet reviewed" banner, section headings, and every body block as a dashed "To be written" note → AC-1, AC-2
- [ ] View each page at 375px and 1280px, light and dark → text reads well, no horizontal scroll, nothing cut off → AC-2
- [ ] Tab through `/terms` with the keyboard → the footer links and "Need urgent help?" each show a visible focus ring; Enter on "Need urgent help?" opens `/crisis` → AC-2, AC-4
- [ ] Open `/book`, `/booking/<a real token>` and the four legal pages → the footer sits below the content outside `<main>`, with a "Legal" navigation (Terms, Privacy, Refunds) and a "Need urgent help?" link; each link is 44px tall → AC-4
- [ ] On `/book` leave the box unticked, choose a time, type a name and email, press "Continue to payment" → a visible red message "Please confirm you are 18 or over and accept the terms.", the box is marked invalid, the page stays on `/book`, and the name, email and time are still filled in → AC-5, AC-6
- [ ] On `/book` tick the box → the two links beside it say "(opens in a new tab)" and open `/terms` and `/privacy` in new tabs, so the form is not lost → AC-5
- [ ] Tick the box, then in the browser tools change the hidden `consentVersion` field to `2020-01-01` and submit → "Our terms were updated. Please read and accept them again." shows, and the box stays ticked → AC-5, AC-6
- [ ] Untick the box and set a stale version, then submit → the unticked message wins over the stale version message → AC-6
- [ ] With the box ticked and the real version, submit with fake Razorpay keys → the consent error is gone and the next failure is the payment one; the held slot is released → AC-6, AC-7
- [ ] Open `/crisis`, `/book` and `/booking/<a real token>` → the "If you need help right now" notice shows on each, with "HearMe is not an emergency service" and the helpline entries as "Helpline details to be added" → AC-12
- [ ] Read the Terms, Refunds and Crisis pages → each has a placeholder section saying where the listener's rule for sending help resources and the `HELP_RESOURCES_SENT` refund reason will go → AC-13
- [ ] Right click, view source on a legal page; check the Network tab and cookies → no third party script, no request to another origin, no cookie set → AC-2

## Commands

- [ ] `pnpm exec vitest run --project unit src/legal` → all pass, including `consent-history.test.ts` → AC-1, AC-8
- [ ] Change one word in `src/legal/content/snippets.ts` without a new version, run the same command → `consent-history.test.ts` fails and prints the exact version and fingerprint line to add; undo the change → AC-8
- [ ] `pnpm exec vitest run --project unit src/legal/word-rule.test.ts` → pass; add "therapy" to a string in `src/app/book/page.tsx` and rerun → fails with `file:line`; undo → AC-10
- [ ] `pnpm exec vitest run --project unit src/legal/launch-guard.test.ts` → pass → AC-11
- [ ] `curl -s localhost:3000/sitemap.xml` → an empty `urlset` while every document is a draft; `curl -s localhost:3000/robots.txt` → `Allow: /` and a `Sitemap:` line built from `APP_BASE_URL` → AC-3, AC-16
- [ ] `curl -s localhost:3000/terms` → `<meta name="robots" content="noindex, follow">`, a canonical link `<APP_BASE_URL>/terms`, and the title "Service terms · HearMe" → AC-3
- [ ] `RAZORPAY_KEY_ID=rzp_live_x pnpm build` → fails at `prebuild` before `next build`, naming all 12 blockers; with `rzp_test_` keys it prints one warning and builds → AC-11
- [ ] `RAZORPAY_KEY_ID=rzp_live_x pnpm start` after a build → the instrumentation hook throws "Refusing to start with live Razorpay keys…" and every request returns 500; with test keys the server starts and logs one warning → AC-11
- [ ] `TEST_DATABASE_URL=<local postgres> pnpm exec vitest run --project unit` → all pass, including the consent cases in `start-booking.integration.test.ts` and `src/legal/policy.integration.test.ts` → AC-6, AC-7, AC-9
- [ ] `pnpm migrate:diff` against a migrated database → "No difference detected", exit 0 → AC-14
- [ ] `pnpm test:e2e` with the app built and the database seeded → all of `e2e/legal.spec.ts` passes → AC-15
- [ ] `grep -rn "TRACER_CONSENT_VERSION\|tracer-0" src prisma` → no hits → AC-7
- [ ] `git diff main -- src/shared/env.ts` → no new environment variable → AC-16

## Value sourcing (one step per row of the spec's table)

- [ ] Legal pages: change a document's `title` or `description` in `src/legal/content/`, build → the page and its metadata show the new words (needs a new version first, see AC-8) → AC-2
- [ ] Draft banner, "To be written", checkbox label, error messages and footer labels: change one entry in `snippets.ts` → every place that shows it changes, and no component holds its own copy → AC-1
- [ ] Sitemap `lastModified`: set a document to `reviewed: true` with `lastUpdated: "2027-03-04"` → `/sitemap.xml` lists only that document with `2027-03-04` → AC-3
- [ ] `/book` hidden version: view source → the hidden `consentVersion` equals `CONSENT_VERSION`; the browser bundle does not contain the documents (search `.next/static` for a placeholder note) → AC-5
- [ ] Refund page number: change `REFUND_WINDOW_HOURS`, bump the version, build → the refund page note shows the new hours; after `prisma db seed` the active `CancellationPolicy` row has the same `fullRefundUntilHoursBefore` and an `AuditLog` row `POLICY_CHANGED` exists → AC-9
- [ ] Privacy page numbers: change `CONTACT_RETENTION_DAYS` or `NOTE_RETENTION_DAYS` → the privacy note shows the new days → AC-9
- [ ] Canonical url: run with `APP_BASE_URL=https://example.test` → canonical links and the sitemap and robots urls use that origin, with no trailing slash doubling → AC-3, AC-16
- [ ] Stored consent version: after a successful booking, `SELECT "consentVersion" FROM "Booking"` → equals `CONSENT_VERSION` on the server, even if the form sent an older value that was then rejected (the client value is only compared) → AC-7
- [ ] Confirmation email: run the confirmation step for a booking → the text ends with the crisis notice and "Service terms: <APP_BASE_URL>/terms"; no name or note appears → AC-12
- [ ] Launch guard mode: the same content with `rzp_live_` and `rzp_test_` keys gives "live" and "test" → AC-11
- [ ] Policy row: insert an older row with empty rules, run `ensureCancellationPolicy` → a new effective dated row is added, the old row is untouched, and the active row is the one with the latest `effectiveFrom` not after now → AC-9
- [ ] Helpline list: fill in one helpline number and its verified date → the notice on `/crisis`, `/book`, the status page and the email all show the same entry → AC-12

## Acceptance-criteria coverage

- AC-1 covered by the module and snippet steps, `consent-history.test.ts` · AC-2 by the page, keyboard and no cookie steps · AC-3 by the metadata, sitemap and robots steps · AC-4 by the footer steps · AC-5 by the checkbox, links and hidden version steps · AC-6 by the unticked, stale and both steps and the Postgres tests · AC-7 by the stored version step and the grep · AC-8 by the history guard steps · AC-9 by the policy and number steps · AC-10 by the word rule steps · AC-11 by the build, boot and guard steps · AC-12 by the crisis notice, email and helpline steps · AC-13 by the placeholder section step · AC-14 by `pnpm migrate:diff` · AC-15 by `pnpm test:e2e` · AC-16 by the env diff and canonical steps
