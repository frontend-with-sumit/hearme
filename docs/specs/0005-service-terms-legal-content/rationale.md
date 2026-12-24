# 0005. Service terms and legal content: rationale

Companion to [index.md](index.md). This file holds the decision record: why this design, what else was weighed, and what it rests on.

## Context

HearMe is a paid one to one listening service positioned as a supportive conversation, never therapy, with no client accounts and a data minimised privacy promise. Everything a visitor reads before paying makes a promise: what the service is and is not, that they must be 18 or over, what is kept and for how long, when they get money back, and where to turn in a crisis. Every later screen (the booking steps, the confirmed screen, the emails, manage booking, the retention jobs) quotes or links to those same words. If each screen writes its own version, they drift, and the first time a client relies on a sentence that another screen contradicts, the service has a legal and a trust problem.

Three facts make this feature different from ordinary copy. First, the product handles real payments and personal data under India's Digital Personal Data Protection Act, and the scope marks the workflow as GA because a crisis protocol is a place where a bug has real consequences. Second, the person building it is not a lawyer, and the words are not the engineer's to invent; the feature has to be buildable now without shipping invented legal text. Third, spec 0002 reserved `Booking.consentVersion` and left its meaning to this spec, and spec 0004 shipped a `tracer-0` placeholder with a standing note that it must be replaced before any real client pays.

The data model already exists, so the open questions are about where the words live, how a booking proves which words it accepted, how the system stops draft text reaching real payers, and how positioning rules survive as more screens are written.

## Options considered

### Option 1: A typed TypeScript content module with a consent version guard and a launch guard

All words live in typed objects under `src/legal/`, rendered by four static pages, a footer and a reusable crisis notice. `CONSENT_VERSION` is a manually dated string. A test pins a fingerprint of the content in an append only history file so text cannot change without a new version. Each document carries `reviewed`, pages show a draft banner and `noindex` until it is true, and the app refuses to boot with live Razorpay keys while any document is unreviewed.

**Pros**:
- One source for every screen, page and email; named snippets (the is and isn't framing, the 18 plus line) are reused, not retyped.
- Versioned in git with review, so every wording change has an author and a diff.
- No new dependency and no schema change; static pages are fast and need no database at read time.
- The guards turn "remember to replace the placeholders" into a mechanism.

**Cons**:
- Editing a word needs a pull request and a deploy.
- Long legal prose is less comfortable to edit as TypeScript objects than as plain text.
- The history file is guarded by review, not by cryptography.

### Option 2: MDX files for the documents

Each document is an MDX file with front matter, compiled by Next.js, with shared snippets as components.

**Pros**:
- Long prose reads and edits naturally.
- Familiar to many writers.

**Cons**:
- Adds an MDX pipeline and its configuration to a project that has none.
- Sharing short snippets with plain text emails needs a second path, so the emails would hold their own copy and drift.
- The consent fingerprint and the word rules have to parse MDX, not plain data.

### Option 3: Database backed content with an admin editor

Documents and versions live in tables and are edited in the admin area.

**Pros**:
- Edits without a deploy; a built in version history.

**Cons**:
- The admin area is Slice 5, so this is a large amount of work for words that will change rarely.
- It creates a new thing to secure, back up and keep consistent with the code that quotes it.
- A live edit can change what a client sees between the page and the payment, which makes a true consent record harder, not easier.

### Option 4: Static text inline in each page and email

Each screen keeps its own words, with a shared constant only for the version.

**Pros**:
- Fastest to start; nothing to design.

**Cons**:
- This is exactly the drift problem the feature exists to prevent.
- Nothing pins the text to the version, and nothing enforces the positioning rules.

## Rationale

Option 1 fits the forces in Context. The words are not the engineer's to write, so structure and guards matter more than copy, and a typed module is the cheapest place to put structure that every screen and email can share. Plain text consumers (the confirmation email now, the reminder emails later) can read the same data as the pages, which MDX cannot offer without a second copy. Content that changes rarely and needs review each time belongs in git, not in a database, and it keeps the consent record honest: the version a booking stores identifies text that existed in a specific commit.

The manual dated `CONSENT_VERSION` was chosen over an automatic hash or a commit id because the stored value is read by humans in records and legal conversations, and a typo fix should not silently look like new terms. The guard test closes the risk that a manual version is forgotten, by failing until a history entry exists. The honest limit is that someone could edit the latest history entry in place; the diff makes that visible to a reviewer, and the spec states it.

The launch guard is the answer to a real danger rather than a convenience. Spec 0004 recorded that the placeholder consent text must be replaced before any real client pays, and a follow up note is easy to lose. Tying live payments to `reviewed` flags makes the rule part of the boot sequence. It is cheap (a pure function and a call in `instrumentation.ts`), it fails loudly at start, and it needs no new infrastructure. The runner up, a banner only, was rejected because it depends on someone looking.

The refund window lives in the content module and feeds both the page and the seeded `CancellationPolicy` row, instead of the page reading the database, because a live read lets the text change without a version bump, which would break the consent record. The cost is that a policy change is two coordinated edits in one pull request, which the integration test checks.

You chose to ship structure with empty placeholders, not drafted text. That avoids shipping words nobody has reviewed, at the price that screens look unfinished until the real words arrive. The draft banner makes this visible and honest.

## References

**Project sources** (verifiable, in this repo):
- `AGENTS.md`: folder by feature, typed env module, named exports only, no `any`, WCAG 2.2 AA with 44px targets.
- Spec 0002 (data model): reserves `Booking.consentVersion`, defines `CancellationPolicy` as effective dated rows, sets contact details retention at 90 days and the note at 7 days, and defines the `HELP_RESOURCES_SENT` refund reason.
- Spec 0004 (core booking thread): the `tracer-0` placeholder, the booking form, the confirmation email and `src/instrumentation.ts` boot check this spec extends.
- Spec 0003 (design system and UI foundation): the components the pages and footer reuse.
- `docs/scope/scope.md`, item 6: the intent and the done when line for this feature.

**Practices and standards**:
- Data minimisation: store only the version string as the consent record, with no IP or device data.
- Explicit consent through an unticked checkbox, enforced on the server.
- Single source of truth for numbers shown to people and enforced by the system.
- Fail fast at boot for a condition that must never reach production (the launch guard).
- India's Digital Personal Data Protection Act as the compliance scope, with the specifics left to a lawyer.
