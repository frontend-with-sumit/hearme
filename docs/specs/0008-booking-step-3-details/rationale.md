# 0008. Booking step 3: your details, rationale

The decision record for [spec 0008](index.md). The build spec is `index.md`; this file holds the why.

## Context

> ⚠️ Premise note: the design promises "Deleted 7 days after your session" in the note warning, but the job that does the deleting (item 17) is not built, and the email help text promises "one reminder" while item 25 plans two. Both are statements to a visitor about what the product will do, so a launch with them unfulfilled would tell a visitor something untrue. This spec keeps the design copy, flags it, and makes the launch guard enforce the first.

Step 3 is where HearMe first collects personal data. A visitor has chosen a session and a time; now they give a name, an email, optionally a phone number, and optionally a short note that may be very personal. The product's promise is privacy and honesty about it, so this screen decides how much is asked, how it is stored, and what the visitor is told.

The pieces around it are already decided. Spec 0007 says the single real hold is created at this submit, together with the details, so a booking never exists without contact details (spec 0004). The encrypted envelope, the per field erasure timers and the `Booking` columns exist (spec 0002), and `startBooking` already encrypts name and email, takes the hold and creates a Razorpay order in one call. The Figma file has a frame for this step and a separate frame for step 4 that shows the hold countdown and the order summary, which implies the hold exists before step 4 and the order belongs to step 4.

That leaves four problems. Where step 3 ends and step 4 begins (today step 3 also creates the order). What a visitor does when they go back and submit again while their own hold still blocks the slot. How to stop one visitor holding many slots, now that the hold is created here and anyone can submit. And how to treat the copy that promises things later work must deliver. If none is decided, the build invents each at the submit handler.

## Options considered

### Option 1: Hold only in step 3, update the same hold in place, create the order on the pay page

Step 3 validates, encrypts and takes the hold, then redirects to the pay page. The pay page creates the Razorpay order the first time it is needed, through a server action with the same idempotency key as today. A submit that carries the visitor's own hold token updates that hold. A rate limit sits in front of the submit.

**Pros**:
- Step 3 never depends on Razorpay, so a payment outage cannot lose the details or fail the submit.
- Matches the Figma split: step 3 is details, step 4 is the countdown and payment.
- Going back to fix a typo is safe and cannot lose the slot.
- Item 12 builds its screen around a server action that already exists.

**Cons**:
- Moves existing, tested behaviour (the order creation) and changes a spec 0004 rule (the hold is no longer cancelled at once when the order fails).
- More moving parts now: a second server action, a lazy order step, an update in place path.
- Adds a dependency (Upstash) and an outage rule (fail closed).

### Option 2: Hold and order in step 3, as today

Keep `startBooking` as it is and add the new fields. Step 4 only shows the countdown and the pay button.

**Pros**:
- Least code to change now; the flow already works.
- One server call, one redirect.

**Cons**:
- Step 3 stays coupled to Razorpay: an outage fails the submit after the details were typed, and the hold is cancelled.
- Every visit to step 3 that submits creates an order, including people who then abandon.
- A visitor who goes back still clashes with their own hold unless something else handles it.
- Contradicts the hold only choice and the step 3 and step 4 split in Figma.

### Option 3: Keep the details out of the database until payment

Carry the details in a short lived cookie or the address, and create the hold and the order only on the pay page.

**Pros**:
- Nothing is stored for a visitor who abandons step 3.
- No hold exists until the visitor commits to paying.

**Cons**:
- Breaks spec 0007 and spec 0004: personal data would travel in an address or a cookie, which the privacy rules forbid.
- The slot is not protected while the visitor types, so "just taken" appears at the pay step, after the visitor has given everything.
- Needs signed, encrypted cookie machinery that does not exist.

## Rationale

Option 1 follows the forces in Context. The product's first duty at this step is to protect the visitor's data and not lose it, and Option 2 puts a third party outage between the visitor and a saved submit. Option 3 saves nothing for the abandoner at the cost of personal data in transit and a worse failure at the end. Option 1 also lines up with the Figma frames, where the countdown appears only on step 4, and it reuses the idempotency key pattern the payment code already relies on.

Five calls inside it were settled in the design conversation or by recommendation:

- **Update in place for a resubmit** (chosen over release then recreate, and over doing nothing). Releasing the hold lets another visitor take the slot in the gap, and doing nothing makes the visitor wait out ten minutes, so rewriting the held booking is the only approach that cannot lose or block the slot. It keeps the original expiry so a visitor cannot hold a slot forever by resubmitting. The token is already a safe capability: the pay page address carries it today.
- **A rate limit now, with Upstash** (chosen over leaving it to item 12). The hold is created here, so an abuse path opens here. Upstash is the stack's chosen Redis (spec 0001) and its skill is installed, so this adds a service but no new decision. The limit key is a keyed hash of the IP so the product stores no raw address, in line with data minimisation.
- **A database hold cap beside the IP limit** (added after the cross check). An IP limit does little against a spread out attacker who wants to hold the whole calendar, and it depends on Redis. A cap in the database (one active hold per email hash, 30 in total) needs no service and still works when Redis is down, so the two guards cover each other.
- **Fail closed when the limiter is down** (the engineer chose this over letting the booking through). The runner up, fail open, protects a paying visitor from a helper outage and relies on the database constraint to prevent double booking, but it removes the protection exactly when a flood could happen. The engineer preferred protection, and accepted that a Redis outage then stops bookings; the follow up asks to watch the numbers after launch.
- **Keep the design copy and block launch on item 17** (chosen over softening the copy). The design wording is better for the visitor and it is true once item 17 exists, and a guard that fails a live build until then makes the promise safe rather than forgotten.

Smaller calls made while writing, each with its runner up: the phone number is checked loosely (7 to 15 digits, optional plus) because visitors may be abroad, with an India only pattern as the runner up; the note counts Unicode characters so an emoji is one character, with raw string length as the runner up because it is what a browser `maxlength` does, so the server is the judge; the phone disclosure is a native `<details>` so it works without scripts, with a script driven reveal as the runner up; the summary pill shows the visitor's zone and IST because step 2 and the pay page do, with Figma's IST only pill as the runner up; and a refused order creation keeps the hold so the visitor can retry, with cancelling it at once (today's behaviour) as the runner up.

## References

**Project sources**:
- `AGENTS.md` (the rules and the Tracer Bullet approach), specs 0002, 0004, 0005, 0006 and 0007, the Figma frames "3 · Minimal details" and "4 · Payment (slot on hold)", and the existing `startBooking`, `BookingForm`, encryption and pay page code.

**Practices & standards**:
- Idempotency keys for money operations.
- Progressive enhancement for forms.
- Data minimisation and per field encryption under India's DPDP Act.
- Fail closed versus fail open for a protective control, decided per case by what the control protects.
