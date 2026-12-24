# Changelog

All notable changes to this project are documented in this file.
The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added
- Added step 1 of booking, "choose a session", at `/book`. A visitor picks a 30 or 60 minute session from two cards that show the price including GST (₹900 and ₹1,600 at launch), reads a short "Before you book" card and three reassurances (Google Meet, 18 or over, the refund window), and presses "Choose a time". The choice lives in the page address, so Back, a refresh and a browser with scripts turned off all work. A missing or unusable choice shows a clear message and never an error page. If no session can be booked, the page says booking is not open and still shows the crisis notice (see spec 0006).
- Added a tagline to each session type, with a migration that fixes the one untouched old seed row to the launch values and adds the 60 minute session when none exists, so a deployed database shows both cards without running the seed (see spec 0006).
- Added tests for step 1: unit, Postgres, and Playwright checks that cover the address rules, the price shown matching the amount charged, the migration data fix, the step 2 session error, and the closed page (see spec 0006).
- Scaffolded the HearMe project: a Next.js 16 (App Router) + TypeScript application, pnpm managed, with Tailwind CSS 4 and ESLint configured, building and type checking clean (see spec 0001).

### Changed
- The booking form now takes the session chosen on step 1. The server reads the session length and price from that session's row, so the slots, the stored price and the Razorpay order all follow the choice, and the browser never sends a price or a length. A missing or unknown session is refused with a link back to step 1, and no hold, order or payment is created (see spec 0006).
- The home page "Book a session" button now links to `/book`.
- The consent version moved to `2026-12-22` because the "Before you book" card changed what visitors read before accepting the terms (see spec 0006).
