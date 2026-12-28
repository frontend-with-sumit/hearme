# Changelog

All notable changes to this project are documented in this file.
The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added
- Added step 2 of booking, "choose a date and time", at `/book?step=time`. A visitor sees a month calendar, picks a day, then picks a start time. Only days and times that can really be booked are offered. Days and times are shown in the visitor's own time zone, with a "Change" control to pick another zone, and a small script suggests the browser's zone once. Everything the visitor chose lives in the page address, so Back, a refresh and a browser with scripts turned off all work. A bad value in the address is ignored and never shows an error page. Pressing "Continue" with no time chosen shows "Please choose a time." and a time that has gone shows "That time is no longer available." Step 2 stores nothing and takes no hold (see spec 0007).
- Added the real availability rules behind step 2: weekly opening hours, blocked dates, a buffer between sessions, minimum notice, how far ahead people can book, and a limit per day. One function decides which times are open, in India time, and it is shared by the page and by the booking action, so the page never offers a time the action would refuse. The launch hours are Monday to Saturday, 10:00 to 13:00 and 15:00 to 18:00 IST, with Sunday closed. The read of existing bookings uses schedule columns only, so no personal data is touched (see spec 0007).
- Added a migration that fills the opening hours on a deployed database, only where they are still the empty seed value, so hours you have already edited are never changed. The seed uses the same launch hours (see spec 0007).
- Added a placeholder step 3 at `/book?step=details`. It shows the chosen time in the visitor's zone and in IST, with today's booking form beneath it, until the real details step is built. If the time is missing or no longer open, the visitor returns to step 2 with a message (see spec 0007).
- Added tests for step 2: unit tests for the availability rules, the address parsing, the calendar and the zone helpers, a Postgres test for the migration, and Playwright runs with scripts on and off (see spec 0007).
- Added step 1 of booking, "choose a session", at `/book`. A visitor picks a 30 or 60 minute session from two cards that show the price including GST (₹900 and ₹1,600 at launch), reads a short "Before you book" card and three reassurances (Google Meet, 18 or over, the refund window), and presses "Choose a time". The choice lives in the page address, so Back, a refresh and a browser with scripts turned off all work. A missing or unusable choice shows a clear message and never an error page. If no session can be booked, the page says booking is not open and still shows the crisis notice (see spec 0006).
- Added a tagline to each session type, with a migration that fixes the one untouched old seed row to the launch values and adds the 60 minute session when none exists, so a deployed database shows both cards without running the seed (see spec 0006).
- Added tests for step 1: unit, Postgres, and Playwright checks that cover the address rules, the price shown matching the amount charged, the migration data fix, the step 2 session error, and the closed page (see spec 0006).
- Scaffolded the HearMe project: a Next.js 16 (App Router) + TypeScript application, pnpm managed, with Tailwind CSS 4 and ESLint configured, building and type checking clean (see spec 0001).

### Changed
- The booking form now takes the session chosen on step 1. The server reads the session length and price from that session's row, so the slots, the stored price and the Razorpay order all follow the choice, and the browser never sends a price or a length. A missing or unknown session is refused with a link back to step 1, and no hold, order or payment is created (see spec 0006).
- The home page "Book a session" button now links to `/book`.
- The consent version moved to `2026-12-22` because the "Before you book" card changed what visitors read before accepting the terms (see spec 0006).
- The booking action now checks the chosen time against the same availability rules as the page. A time that is not open returns "That time was just taken. Please choose another." with a link back to step 2. If the opening hours are missing or unusable, the visitor sees "Booking is not open right now. Please check back soon." and the owner gets an error in the log (see spec 0007).
- The time zone sent with a booking is now the zone checked on step 2, cleaned up to one standard name (for example `asia/kolkata` and `Asia/Calcutta` both become `Asia/Kolkata`), not a guess from the browser. Offset values such as `+05:30` are ignored (see spec 0007).
- The page title now matches the screen: step 2 keeps "Choose a date and time", step 3 uses "Your details", and the closed and no times messages use their own wording (see spec 0007).
- The consent version moved to `2026-12-24` because the wording around step 2 changed what visitors read before accepting the terms (see spec 0007).

### Removed
- Removed the old throwaway list of ten fixed time slots, now replaced by the real availability rules (see spec 0007).
