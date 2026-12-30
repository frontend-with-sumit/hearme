# 0009. Booking step 4: the payment screen, rationale

The decision record for [index.md](index.md): why, and what else was weighed. `/develop` skips this file.

## Context

> ⚠️ Premise note: scope item 12 ("Take payment through Razorpay hosted checkout against a real countdown hold, confirming the booking only on a verified webhook") reads as if the payment pipe were unbuilt. It is built: spec 0004 shipped the hold, the Razorpay order, the checkout `timeout`, the signature verified and deduplicated webhook, the confirming transaction and the automatic refund of a late payment, and spec 0008 moved the order creation onto the pay page. What is missing is the screen the visitor sees, and a few behaviours around it. Treating this as a payment integration would re specify finished work, so this spec is the screen and the behaviours, and the scope row should be reworded.

HearMe takes a visitor from a chosen time to a paid, confirmed booking. After step 3 the visitor lands on `/booking/<token>`, a thin page from the first thread: a heading, the time, a Complete payment button that opens Razorpay at once on arrival, and the status states. Your Figma file has a real payment frame (`4 · Payment (slot on hold)`, node `4:281`): "Last step.", a hold timer, an order summary with a total, a secure checkout note, a Pay button and the refund line. The page shows none of that, never shows the price or the GST, and has no countdown, so a visitor cannot see how long their time is held or what they are about to be charged.

The screen touches money and personal data. Payments are in India through Razorpay's hosted window, so card details never reach HearMe and the card data scope stays small (PCI DSS, the card industry standard). The page reads one encrypted personal field if it shows a name, which falls under India's data protection law (DPDP), and the product promise is data minimised. The hold is also a shared resource: a slot is held for 10 minutes against everyone else, so the countdown must be truthful and a payment must not land after the time is released, because that costs the visitor a charge and a refund.

Constraints already in force: the browser never confirms a booking (the webhook does, spec 0004), pages carry no personal data except where a spec allows it (spec 0004 AC-13), the Razorpay order notes carry none (spec 0004 AC-3), copy lives in named snippets guarded by a versioned legal fingerprint (spec 0005), and the build approach is Tracer Bullet with a GA workflow.

## Options considered

### Option 1: Build the Figma screen on the existing page and pipe

The waiting for payment state of `/booking/<token>`, the page that already shows processing, hold ended, not booked and confirmed, becomes the real step 4 screen. The countdown, the summary, the press to pay button and the failure path are added; nothing about how a booking is confirmed changes.

**Pros**:
- One URL for the whole life of a booking after step 3, so a refresh, a second device or a late payment lands on the right view, and the link is the capability.
- Reuses the finished, tested pipe; the risk is in the screen, which is small and testable.
- No schema change and no new route to keep in step.

**Cons**:
- The page does several jobs (pay, wait, show the result), so the waiting state needs its own care to stay readable.
- The first name makes the page carry personal data in one state.

### Option 2: A separate step route for paying

Add `/book?step=payment` (or similar) as the fourth step of the stepper, and redirect to the status page after payment.

**Pros**:
- The four steps share one route family and one shell, so step 4 looks like steps 1 to 3 in the code.
- The status page stays only about outcomes.

**Cons**:
- Two places that both show a held booking (the step and the status page), and the hold ended and processing views would need to exist in both or redirect.
- The token page is already what step 3 hands over to and what an emailed link opens, so a second route adds a redirect hop and a way for the two to disagree.

### Option 3: Keep the thin page until the confirmed screen is built

Leave the pay page as it is and design payment together with the confirmed screen (item 14) later.

**Pros**:
- No work now; one design pass for both screens.

**Cons**:
- The visitor still never sees a price or a countdown before paying, which is the least acceptable thing about the product's money step.
- Item 14 depends on a working payment step, so this only moves the work and delays proof of the failure and cutoff behaviours.

## Rationale

Option 1 fits the forces in Context. The money pipe is finished and verified, so the new work is presentation and a few rules, and the cheapest correct place for presentation is the page the pipe already hands over to. One URL also gives the right behaviour for free in the awkward cases: a visitor who pays and then refreshes, pays on one device and watches on another, or pays just as the hold ends all land on the same page, which already keeps refreshing for exactly that. Option 2 would make the code look tidier at the cost of two views of one booking that can disagree, and Option 3 leaves the visitor paying blind.

The countdown, the cutoff and the failure path are the load bearing parts. The countdown is computed once on the server and counted on a monotonic clock in the browser because a visitor's device clock can be wrong by minutes, and a timer that lies about a held slot is worse than none. The Pay button closing 60 seconds early is a product rule and was chosen over keeping Pay open to zero: a UPI or bank payment can take a minute, and a capture landing after the hold ends is refunded automatically but leaves the visitor with a charge and a refund days later. The rule makes that the exception at the cost of the last minute of the hold, and the same cutoff is enforced on the server so a stale tab cannot create an order past it. A failed payment keeps the hold because Razorpay allows retrying the same order, and losing a slot to one declined card is the wrong trade.

Two choices differ from my recommendation, and the engineer made them knowingly. First, the engineer chose to show the first name ("For Sam", as in Figma) where I recommended leaving the row out. Based on the privacy first promise and spec 0004 AC-13, leaving it out keeps the link free of personal data, and showing it works but means anyone holding the link sees the name in the waiting state. The spec limits the cost: the name is decrypted on the server in that one state only, never in the title, address, logs, props or other views, and the pages stay `no-store`. Second, the engineer chose to show price and GST as two lines where I recommended one total with the Figma note. The two lines are clearer for a payment in India, but they state a rate and a tax position, so the wording and a statement that the business is GST registered must be confirmed before launch; the follow up records it, and the total still comes from the one price function so the lines can never disagree with the amount charged.

The rest follows the recommendations: Razorpay opens only on a press (so the visitor reads the summary first), no prefill (nothing about the visitor is handed to Razorpay by us), the Back arrow goes to step 3 with the same hold, and the states without frames are composed from the design system.

An independent cross check (a different model, read only) then tested the draft. It raised gaps the author had missed, all folded into the spec: the sleeping tab that makes a monotonic timer wrong, one database clock and one rounding rule for the boundary, a view that only moves forward across refreshes, a first load already at the cutoff, a resubmit that keeps the booking and its order, a row lock so two tabs create one order, the meaning of `payment.failed` while the window stays open, a script that fails to load, a no script timer that cannot freeze, and a test that sets the hold to 65 seconds because a real 10 minute hold cannot be waited out. It also argued, and I agreed, that Razorpay's script should load only on the first press: a third party script on the page can read the first name and the address that carries the capability, and the lazy load removes the "disabled until ready" state and any script on the closed and ended views for the cost of about a second on the first press. It suggested turning off automatic capture so a late payment is released and not refunded; that is a larger change to the pipe, so it is recorded as a follow up and not taken here.
