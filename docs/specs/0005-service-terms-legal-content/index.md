# 0005. Service terms and legal content

**Date**: 2026-12-15
**Status**: In Progress

## Summary

This designs one place in the code where every legal and positioning word lives (the Service terms, the privacy notice, the refund policy and the crisis help text), four public pages that show them, a small footer that links to them, and the required consent checkbox on the booking form. The actual words are left as clearly marked placeholders for you or a lawyer to write, and a launch guard refuses to build or start the app with live Razorpay keys until a person marks each document as reviewed and fills in every placeholder. Each booking records a dated version string, and a test makes sure the text cannot change without a new version. It needs no database migration, because spec 0002 already reserved `Booking.consentVersion`.

## Requirements

**User stories**:
- As a visitor, I want to read the terms, privacy notice, refund policy and crisis help in plain language, and to agree to them knowingly before I pay, so that I know what the service is and is not.
- As the listener, I want all legal and positioning words in one place that I can edit without touching screens, with the "never therapy" rules enforced and a guard against going live with draft text, so that nothing misleading or unreviewed reaches a real client.
- As the engineer, I want each booking to record exactly which version of the text the client accepted, so that the consent record is true.

**Acceptance criteria** (the contract, each criterion is IDed and independently checkable):
- **AC-1**: A typed content module under `src/legal/content/` holds four documents (`terms`, `privacy`, `refunds`, `crisis`) and the shared snippets (the is and isn't framing, words to use, words to avoid, the 18 plus line, the data minimised promise, the crisis block). Each document has `slug`, `title`, `description`, `reviewed` (boolean), `lastUpdated` (a `YYYY-MM-DD` date) and an ordered list of sections made of typed blocks (`paragraph`, `list`, `placeholder`). Every visitor facing phrase that is not a document body (the checkbox label, the form error messages, the draft banner, the "To be written" note, the footer link labels, the "not an emergency service" sentence) is a named entry in `snippets.ts`, not a string inside a component. Operator details and helpline entries use the same `placeholder` shape, so the guard can detect them. At the end of this build every document is `reviewed: false` and every body block is a `placeholder` that says what must be written there. No invented legal text is shipped.
- **AC-2**: The pages `/terms`, `/privacy`, `/refunds` and `/crisis` render from the module as static pages. Each shows one `h1`, the last updated date, section headings with anchor ids, and placeholder blocks as a visible "To be written" note. While `reviewed` is false the page shows a "Draft, not yet reviewed" banner. The pages use only existing design system parts, read well at 375px and 1280px, are fully keyboard usable with visible focus, and load no third party script and set no cookie (checked by AC-15 and the accessibility pass in build task 9).
- **AC-3**: Each page has its own title and description (from the document's `title` and `description`) and a canonical link built from `APP_BASE_URL`. A page is indexable only when its document is `reviewed: true`, otherwise it carries `noindex`. `/sitemap.xml` lists only reviewed documents (never a `noindex` page), with `lastModified` taken from `lastUpdated`. `/robots.txt` allows crawling and points at the sitemap; no admin host exists yet, so it needs no host rule, and the admin feature adds one.
- **AC-4**: A shared footer in the root layout shows on every page, tested on `/book`, `/booking/<token>` and the four legal pages. It sits outside `<main id="main-content">` and inside `ThemeProvider`. It is a `footer` landmark with a navigation labelled "Legal" linking Terms, Privacy and Refunds, plus a "Need urgent help?" link to `/crisis`. Links meet the 44px touch target and show visible focus.
- **AC-5**: The `/book` form has a required, unticked checkbox with the label from `snippets.ts` ("I am 18 or over, and I accept the Service terms and Privacy notice"). The two links sit outside the clickable label text, open in a new tab so the form is not lost, and say "(opens in a new tab)". The checkbox is controlled, so it stays ticked after a failed submit such as "slot taken", like the time zone value. The form also carries a hidden `consentVersion` holding the version the page was rendered with, passed in as a prop by the server page, so the browser bundle never imports the documents.
- **AC-6**: `startBooking` rejects the request with `INVALID_INPUT` and `fieldErrors.consent` when consent is not given (message: "Please confirm you are 18 or over and accept the terms.") or when the submitted `consentVersion` is not the active one (message: "Our terms were updated. Please read and accept them again."). If both apply, the unticked message wins. The action reads the box as `formData.get("consent") === "on"`, and validation is on the server with a visible error, not the browser's native `required` tooltip. A rejected request creates no hold, no Razorpay Order and no `Payment` row. The check is on the server, so a visitor cannot bypass it by editing the page.
- **AC-7**: A successful booking stores the active `CONSENT_VERSION` in `Booking.consentVersion`, replacing the `tracer-0` placeholder (the `TRACER_CONSENT_VERSION` constant is removed). No other consent data is stored: no IP address, no device details, no separate consent table (checked by the empty schema diff in AC-14).
- **AC-8**: A guard test enforces the version rule. `src/legal/consent-history.json` is an append only list of `{ version, fingerprint }`. `canonicalContent()` returns everything a visitor reads (all documents including `reviewed`, `lastUpdated` and `description`, the snippets, the operator details, the helplines and the settings numbers) as sorted key JSON, and the fingerprint is its SHA 256. `CONSENT_VERSION` has the format `YYYY-MM-DD` or `YYYY-MM-DD-N` (N is a whole number for a second change on the same day) and is compared by a parser (`parseVersion`), never as strings. The test fails unless the last entry equals the current `CONSENT_VERSION` and the current fingerprint, versions strictly increase by that parser, and consecutive entries have different fingerprints. A text change therefore cannot ship without a new dated version and a new history entry.
- **AC-9**: Numbers have one source. `REFUND_WINDOW_HOURS` (24) and the retention days (90 for contact details, 7 for the note, from spec 0002) live in the content module settings. The refund page text renders from them. A shared function `ensureCancellationPolicy(db, now)` (extracted from `prisma/seed.ts` and called by both the seed and the tests) creates a new effective dated `CancellationPolicy` row from them whenever the active row's `rules` differ, and writes an `AuditLog` row for the change, as spec 0002 requires. The active row is the one with the latest `effectiveFrom` not after `now`. `rules` is checked with a zod schema (`{ fullRefundUntilHoursBefore: number }`) and compared by deep equality. This spec defines only that one key; scope item 23 may extend the shape. An integration test fails if the active policy's `rules` do not match the settings after `ensureCancellationPolicy` has run.
- **AC-10**: A word rule test scans user facing source (`src/app`, `src/booking`, `src/payments`, `src/legal`, `src/components`, excluding tests and stories) through the TypeScript syntax tree, looking only at string literals, template literal text and JSX text (not code comments or identifiers). It matches whole words, case insensitively (so "secure" and "patiently" are safe), for the words to avoid and their forms (therapy, therapist, therapeutic, counselling, counseling, counsellor, treatment, diagnosis, diagnose, clinical, patient, cure) and fails with `file:line`. The avoid list's own file (`snippets.ts`) is exempt by path. A line marked `legal-copy-allow: <reason>` (or the line before it) is exempt, for sentences that say what the service is not.
- **AC-11**: A pure launch guard, `legalLaunchBlockers(razorpayKeyId, documents, operator, helplines)`, returns every blocker: an unreviewed document, a placeholder operator detail, a placeholder helpline number or an unverified helpline (`verifiedOn` still a placeholder). It runs in two places: a `prebuild` script, so a build with live keys fails before anything is deployed, and `src/instrumentation.ts` at server start as a second check (on Vercel that runs at each cold start). Both read the key from `getEnv().razorpayKeyId`. If it starts with `rzp_live_` and there is any blocker, the build or boot fails with a message naming each one. With test keys it logs a warning and continues.
- **AC-12**: A crisis notice (a statement that HearMe is not an emergency service, plus the helpline list from the module) is one reusable component and one plain text renderer. The notice is a server component. It is mounted on `/crisis`, on `/book` above the form, and on the booking status page next to the Suspense boundary, and its text form is added to the existing confirmation email together with the Terms link (the pure renderer gains a `termsUrl` input built in `confirm-flow.ts`). Each helpline entry has `label`, `number` and `verifiedOn`, and starts as a placeholder.
- **AC-13**: The terms, refunds and crisis documents state, as placeholder sections, where the listener's rule for sending help resources and the existing `HELP_RESOURCES_SENT` refund reason will be described. No refund code changes in this spec.
- **AC-14**: The feature needs no Prisma migration. `prisma migrate diff` is empty at the end of the build.
- **AC-15**: A Playwright check visits the four pages and confirms one `h1` each, the footer links work, the crisis link is reachable by keyboard, and the unticked checkbox blocks submitting `/book` with a visible error. The e2e job in `.github/workflows/ci.yml` seeds the database first, since `/book` needs the seeded session type and settings.
- **AC-16**: No new environment variable is added. The canonical links use the existing `APP_BASE_URL` through the typed env module.

## Decision

**Chosen option**: Option 1: A typed TypeScript content module with a consent version guard and a launch guard.

Keep every legal and positioning word in one typed module in git, render it through four static pages, a footer and a reusable crisis notice, record a manually dated `CONSENT_VERSION` on each booking, and block live payments until a person marks each document reviewed.

**Implementation skills**: `vercel-react-best-practices` (`vercel-labs/agent-skills`, `.agents/skills/vercel-react-best-practices/`) · `tailwind-design-system` (`wshobson/agents`, `.agents/skills/tailwind-design-system/`) · `shadcn` (`shadcn-ui/ui`, `.agents/skills/shadcn/`) · `playwright-cli` (`microsoft/playwright-cli`, `.agents/skills/playwright-cli/`)

## Rationale

Reasoning and options: see [rationale.md](rationale.md).

## Feature design

**Data model sketch**:
No schema change.
- `Booking.consentVersion` (String, required, already in spec 0002) stores the active version, for example `2026-12-15`. One version covers all four documents.
- `CancellationPolicy` (`id`, `effectiveFrom`, `rules` JSON) keeps its shape. A policy change is a new row. `rules` gains the keys `fullRefundUntilHoursBefore` (number) from `REFUND_WINDOW_HOURS`. The current seeded row has `rules: {}` and is replaced by a new effective dated row on the next seed run.
- Consent time is `Booking.createdAt`. No consent table, no IP, no device data.

The module (no database), under `src/legal/`:

| File | Holds |
|---|---|
| `content/types.ts` | `LegalDocument` (with `description`), `Section`, `Block` (`paragraph`, `list`, `placeholder`), `Placeholder` (`{ kind: "placeholder", note }`), `Helpline` (`label`, `number`, `verifiedOn`, each a value or a `Placeholder`) |
| `content/settings.ts` | `REFUND_WINDOW_HOURS`, `CONTACT_RETENTION_DAYS`, `NOTE_RETENTION_DAYS`, `CONSENT_VERSION` |
| `content/snippets.ts` | is and isn't framing, words to use, words to avoid, 18 plus line, data promise, and every visitor facing UI phrase (checkbox label, consent error messages, draft banner, "To be written" note, footer labels, the not an emergency sentence) |
| `content/operator.ts` | legal name, address, contact email, grievance contact (each a value or a `Placeholder`) |
| `content/terms.ts`, `privacy.ts`, `refunds.ts`, `crisis.ts` | one document each, `reviewed: false` |
| `content/index.ts` | `DOCUMENTS`, `getDocument(slug)`, `CONSENT_VERSION` |
| `content/canonical.ts` | `canonicalContent()` (sorted key JSON of everything a visitor reads) and `contentFingerprint()` |
| `content/version.ts` | `parseVersion(string)` and a compare function for `YYYY-MM-DD` and `YYYY-MM-DD-N` |
| `consent-history.json` | append only `{ version, fingerprint }` list |
| `launch-guard.ts` | `legalLaunchBlockers(keyId, documents, operator, helplines)` (pure), used by the `prebuild` script and `src/instrumentation.ts` |
| `policy.ts` | `ensureCancellationPolicy(db, now)`, the zod schema for `rules`, used by `prisma/seed.ts` and the tests |
| `legal-page.tsx`, `crisis-notice.tsx` (server component), `legal-footer.tsx` | rendering; the footer sits in `src/app/layout.tsx` outside `<main>` and inside `ThemeProvider` |

Outline of each document (structure only; the bodies are placeholders):
- **Terms**: what HearMe is and is not (supportive conversation, never therapy, not for emergencies) · who may book (18 or over) · booking and payment · the session (Google Meet, never recorded) · cancellations and refunds (points to Refunds) · your information (points to Privacy) · limits of responsibility · changes to these terms · governing law and contact.
- **Privacy notice**: who we are (the operator, the data fiduciary) · what we collect and why (name, email, optional note, payment reference) · how long we keep it (contact details 90 days, note 7 days) · who processes it (Razorpay, Google, Resend, Neon, Vercel) · your rights (see, correct, delete) and the grievance contact · no analytics and no cookies on legal pages · people under 18 · changes.
- **Refunds**: the window (`REFUND_WINDOW_HOURS`) · automatic refund when a slot cannot be booked or a payment arrives late · refund when the listener cancels · refund when help resources are sent instead of a session (`HELP_RESOURCES_SENT`) · how and when money returns.
- **Crisis**: not an emergency service statement · helplines and emergency numbers (each with `verifiedOn`) · what the listener does if a client may be at risk (placeholder).

**State transitions**:
A document moves one way: `reviewed: false` to `reviewed: true`, changed by a person in a pull request. Any text change needs a new `CONSENT_VERSION` and history entry (AC-8).

**API surface**:
| Endpoint | Method | Key inputs | Key outputs | Auth | Key errors |
|---|---|---|---|---|---|
| `/terms`, `/privacy`, `/refunds`, `/crisis` | GET | none | static HTML | public | 404 never (fixed routes) |
| `/sitemap.xml` | GET | none | urls of reviewed documents only, `lastModified` from `lastUpdated` | public | none |
| `/robots.txt` | GET | none | allow all plus sitemap | public | none |
| `startBookingAction` (server action) | POST | `slotStart`, `preferredName`, `email`, `timeZone`, `consent` (checkbox, read as `=== "on"`), `consentVersion` (hidden) | redirect to `/booking/<token>?pay=1` or field errors | public | `INVALID_INPUT` with `fieldErrors.consent`, `SLOT_TAKEN`, `PAYMENT_UNAVAILABLE` |

`startBooking` input gains `consentAccepted: boolean` and `consentVersionSeen: string`.

**Value sourcing**:
| Action | Value produced / displayed | Source |
|---|---|---|
| Legal pages | document text, title, description, last updated (shown as a date in IST) | the content module (`DOCUMENTS`) |
| Legal pages and form | draft banner, "To be written" note, checkbox label, consent error messages, footer labels | `snippets.ts` |
| Sitemap | `lastModified` | the document's `lastUpdated` |
| /book form | the active version as a prop | `CONSENT_VERSION` read on the server page and passed down, never imported by the client |
| Refund page | refund window in hours | `REFUND_WINDOW_HOURS` in settings |
| Privacy page | retention days | `CONTACT_RETENTION_DAYS`, `NOTE_RETENTION_DAYS` in settings, matching spec 0002 |
| Page metadata | canonical url | `APP_BASE_URL` through `getEnv()`, plus the slug |
| Page metadata | index or noindex | the document's `reviewed` flag |
| /book form | the version the visitor saw | `CONSENT_VERSION`, rendered into a hidden field |
| startBooking | `Booking.consentVersion` | `CONSENT_VERSION` on the server (never the client value; the client value is only compared) |
| Seed | `CancellationPolicy.rules.fullRefundUntilHoursBefore` | `REFUND_WINDOW_HOURS` |
| Confirmation email | crisis text and Terms link | `crisisText()` and a `termsUrl` input built in `confirm-flow.ts` from `getEnv().appBaseUrl` plus `/terms` |
| Launch guard | live or test mode | the `rzp_live_` prefix of `getEnv().razorpayKeyId` |
| Seed and policy test | the active policy row | the row with the latest `effectiveFrom` not after now, written by `ensureCancellationPolicy` |
| Policy change | audit entry | an `AuditLog` row written by `ensureCancellationPolicy`, with no personal data |
| Footer and notice | helpline list | `crisis.helplines` in the module |

**Key invariants**:
- No booking exists whose `consentVersion` is not the version the server held when it was created, and none exists without an explicit consent tick.
- The text and the version cannot drift: a content change fails the guard test until a new version and history entry exist.
- The refund window shown to a visitor is the one the system will enforce, because the page and the `CancellationPolicy` row both come from `REFUND_WINDOW_HOURS`. Today no code reads the window yet; client cancellation is feature 15 and must read the row.
- No unreviewed document is served to real payers: with live Razorpay keys a build fails, and the server will not start, while any document, operator detail or helpline is unreviewed or a placeholder.
- Legal pages set no cookie and load no third party script.
- Avoided words never appear in user facing source unless explicitly marked as negations.

**Security model**:
- Pages are public and hold no personal data. Compliance scope: India's Digital Personal Data Protection Act (DPDP) for consent and the grievance contact, GST and Razorpay rules for refunds. Final legal wording is the listener's and a lawyer's call, which is why every document ships as an unreviewed draft behind the launch guard.
- Consent is enforced on the server, never trusted from the browser.
- Data minimisation: only the version string is stored as the consent record.

**Configuration required**:
None new. The canonical links reuse `APP_BASE_URL`.

**Critical test scenarios** (each maps to an acceptance criterion in ## Requirements):
- Happy path: tick the box, submit, booking is held and `consentVersion` equals `CONSENT_VERSION`, verifies **AC-5**, **AC-6**, **AC-7**.
- Failure case: submit with the box unticked, or with a stale hidden version, gets a field error and creates no hold, no order, no payment row, verifies **AC-6**.
- Failure case: change a word in a document without a new version and the guard test fails, verifies **AC-8**.
- Failure case: live Razorpay key with an unreviewed document stops the boot, verifies **AC-11**.
- Auth/permission: all four pages are public and show no personal data, verifies **AC-2**.

## Build plan

Order follows Tracer Bullet: first prove the thinnest real consent path end to end (module, version, checkbox, server check, stored value), then thicken with pages, footer, numbers, crisis notice, guards and checks.

- [x] 1. Create the content module skeleton: types, settings, snippets, operator placeholders, four documents with placeholder blocks, `CONSENT_VERSION`, `contentFingerprint()`, `consent-history.json` and the AC-8 guard test, satisfies **AC-1**, **AC-8**.
- [x] 2. Wire consent through the booking path: add `consentAccepted` and `consentVersionSeen` to `startBooking`, reject with `fieldErrors.consent`, store `CONSENT_VERSION`, remove `TRACER_CONSENT_VERSION`, add the controlled checkbox and the hidden field (version passed as a server prop) to the form, update every test that calls `startBooking` (the booking tests and `src/payments/handle-razorpay-webhook.integration.test.ts`), and extend the Postgres tests for tick, no tick and stale version, satisfies **AC-5**, **AC-6**, **AC-7**.
- [x] 3. Build the legal page renderer and the four routes with the draft banner, metadata, canonical links, `sitemap.ts` and `robots.ts`, satisfies **AC-2**, **AC-3**, **AC-16**.
- [x] 4. Add the shared footer to the root layout, satisfies **AC-4**.
- [x] 5. Make numbers single sourced: render them into the refund and privacy pages, extract `ensureCancellationPolicy(db, now)` with its zod schema and audit entry, call it from `prisma/seed.ts`, make the integration tests use it, and add the matching test, satisfies **AC-9**.
- [x] 6. Build the crisis notice component and `crisisText()`, mount them on `/crisis`, `/book` and the status page, add the text and Terms link to the confirmation email, add the placeholder help resources sections, satisfies **AC-12**, **AC-13**.
- [x] 7. Add the word rule test with the `legal-copy-allow` marker, satisfies **AC-10**.
- [x] 8. Add the pure launch guard, call it from a `prebuild` script in `package.json` and from `src/instrumentation.ts`, and test test keys, live keys, and each kind of blocker, satisfies **AC-11**.
- [x] 9. Add the Playwright check and a seed step before it in the CI e2e job, run `prisma migrate diff`, and run the accessibility pass on the four pages, satisfies **AC-14**, **AC-15**.

## Consequences

**Positive**:
- One place for every legal word; screens, emails and pages quote it and cannot drift apart.
- The consent record is true: the stored version matches the text a guard test pinned.
- Draft text cannot reach real payers by accident.
- The "never therapy" positioning is enforced by a test as later features add screens and emails.
- No migration and no new dependency.

**Negative / tradeoffs**:
- Changing a word needs a pull request, a new version and a history entry, not a quick edit. That friction is deliberate.
- The app will not start with live keys until the listener or a lawyer has written and reviewed all four documents and the operator details. This is the right blocker, and it must be on the launch plan.
- The history file's last entry could be edited in place to hide a text change; review of the diff is the final guard, and the spec says so rather than pretending otherwise.
- The word scan reads source files line by line, so it can miss a word split across lines or built from pieces. It is a net, not a proof.
- Visitors who re-read updated terms must re-tick the box if the version changed while their form was open.

**Neutral**:
- One version covers all four documents, so any change to any of them bumps it.
- Feature 11 (details step) later thickens the form around the checkbox; features 14 and 16 reuse `CrisisNotice` and `crisisText()`.
- The `tracer-0` placeholder stays on bookings made before this lands; those bookings were test mode only.

## Follow-up

- [ ] The real words: the listener or a lawyer writes the four documents, the operator details (legal name, address, grievance contact) and verifies each helpline number, then flips `reviewed` and bumps `CONSENT_VERSION`. This blocks any live payment by design.
- [ ] DPDP specifics (notice content, verifiable consent for minors, grievance officer rules, cross border processing by Razorpay, Google, Resend, Neon and Vercel) need a lawyer's reading before launch.
- [ ] Item 12 (booking step 4) and item 15 (manage booking) must use `REFUND_WINDOW_HOURS` and the `CancellationPolicy` row rather than copy the number, and item 15 is the first code that enforces the window.
- [ ] Production gets a new `CancellationPolicy` row only when `prisma db seed` runs after a deploy that changes the window. Nothing on Vercel does that today; add it to the deploy steps when the preview deploy resumes.
- [ ] Scope item 23 owns the full shape of `CancellationPolicy.rules`; this spec defines only `fullRefundUntilHoursBefore`.
- [ ] A confirmation email retried across a deploy that changed its body may be rejected by Resend for reusing an idempotency key with a different body; accept it, since sends are retried within minutes.
- [ ] Feature 16 (confirmation email) should keep `crisisText()` and the privacy summary when it thickens the email.
- [ ] Decide when the landing page feature adds the legal links to the home page navigation, beyond the footer.
- [ ] Record in the admin features (18 to 22) who may mark a document reviewed, if it ever moves out of code.
- [ ] `vercel-react-best-practices`, `tailwind-design-system`, `shadcn` and `playwright-cli` are already listed in root `AGENTS.md`; no context file change is owed.
