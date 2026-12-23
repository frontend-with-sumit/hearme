# 0006. Booking step 1: rationale

Build spec: [index.md](index.md)

## Context

> ⚠️ Premise note: the Figma prices (₹900 and ₹1,600) do not match the current seed (₹1,500 plus 18% GST for 30 minutes), and `startBooking` charges `priceInPaise` without adding GST. Left alone, a card could show one price and Razorpay could charge another as soon as GST is turned on. You chose to follow the design (₹900 and ₹1,600 with GST 0), and this spec routes both the card and the Order amount through one function so the two can never differ.

The booking flow in the scope has four steps. Today `/book` is one page, built in the tracer (spec 0004), that picks the first bookable session type, lists open slots and takes a name, email and the consent tick on one screen. Item 9 is the first real screen: a visitor chooses a length, sees the price, and reads what the service is and is not before committing a time.

Several forces shape it. The product is a privacy first listening service with no client accounts, so the screen should store nothing and set no cookie. The legal words are guarded: spec 0005 keeps every visitor facing phrase in one module with a version guard and a word rule, so the reassurance card cannot be written straight into a component. Session names, lengths and prices must come from the database because admin (item 23) will edit them. The visitor may be on a phone with a slow connection, may use a screen reader, or may have scripts blocked, and a booking screen that breaks in those cases loses a person at a vulnerable moment. The Figma file is the design source and covers phone width only.

Not deciding means step 2 to 4 each invent their own way to carry the chosen session, and the tracer's "first bookable session" shortcut stays.

## Options considered

### Option 1: One `/book` route, step and choice in the URL, plain `GET` form

The server page reads `step` and `session` from the address. Step 1 is a native radio form that submits with `GET` to `/book?step=time&session=<id>`. The chosen id is validated on the server and passed to the existing form and server action.

**Pros**:
- Back, refresh and sharing keep the choice. Works with scripts off.
- No stored state, no cookie, nothing to expire.
- The server renders each step, so the price and copy come straight from the database and the content module.
- Smallest change to the working tracer: one new parameter flows through.

**Cons**:
- The address shows the session id (harmless, it is not personal).
- One route handles several steps, so the page needs a small switch on `step`.

### Option 2: Separate routes per step (`/book/session`, `/book/time` and so on)

Each step is its own page, passing the choice by address or a cookie.

**Pros**:
- Clean URLs and one file per step.

**Cons**:
- More files and each step must re check the earlier choices.
- A cookie would break the no cookie promise; passing by address gives Option 1 anyway, with more routes.
- The existing `/book` and its tests would be moved for no gain.

### Option 3: A client side wizard in one component

All four steps live in React state on `/book`.

**Pros**:
- Smoothest feel, no page loads between steps.

**Cons**:
- A refresh loses the choice, and it fails with scripts blocked.
- Prices and slots would need client data fetching, which this stack avoids.
- Reworks the server action flow the tracer proved.

## Rationale

Option 1 fits the forces. The product's promise is to store nothing it does not need, and the address is the lightest place to keep a choice that is not personal. It keeps the page working without scripts, which suits a service people may open on a bad connection or in a hurry, and it keeps every price and word coming from the places that already guard them (the database and the legal content module). It also changes the least in the tracer, which already works end to end.

You chose the Figma file as the design source and the Figma prices as the real prices, so the cards follow the design (₹900, ₹1,600, GST 0). You also chose that nothing is selected on open. The design preselects 60 minutes, and the spec follows your choice, with one exception: a lone bookable session is preselected, because choosing from one card is not a choice. You asked for a disabled button until a choice is made. A disabled button gives no reason, is skipped by keyboard and screen reader users, and cannot work without scripts, so the spec makes the button always available and explains the missing choice in a visible alert. You accepted that change.

The tagline needs a column because the design shows a line under each name that has no other home. Keeping it in the database lets admin edit it later, whereas a map in code would need a release for every wording change. The seed never overwrites an existing row so that a re seed on a real database cannot undo a price the listener set in admin.

Runner up for the data model: keep taglines in a small code map keyed by length. It needs no migration but cannot be edited without a release, so it was not chosen.
