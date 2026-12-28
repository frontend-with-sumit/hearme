-- Spec 0006, AC-7: add the card tagline, fix the one untouched old seed row,
-- and make sure a 60 minute session exists, so a deployed database shows both
-- booking cards without anyone running the seed. The literals below must equal
-- LAUNCH_SESSION_TYPES in src/booking/session-types.ts (a test checks this).

-- AlterTable
ALTER TABLE "SessionType" ADD COLUMN "tagline" TEXT NOT NULL DEFAULT '';

-- Fix the old seeded row, but only while it still has its untouched seed values.
UPDATE "SessionType"
SET "name" = 'A conversation',
    "tagline" = 'one thing off your chest',
    "priceInPaise" = 90000,
    "gstRatePercent" = 0,
    "sortOrder" = 0,
    "updatedAt" = CURRENT_TIMESTAMP
WHERE "name" = '30 minute session'
  AND "priceInPaise" = 150000
  AND "gstRatePercent" = 18
  AND "tagline" = '';

-- Add the 60 minute session only when no 60 minute row exists (a retired row counts).
INSERT INTO "SessionType"
  ("id", "name", "tagline", "durationMinutes", "priceInPaise", "gstRatePercent", "isBookable", "sortOrder", "updatedAt")
SELECT gen_random_uuid()::text, 'A longer conversation', 'room to go deeper', 60, 160000, 0, true, 1, CURRENT_TIMESTAMP
WHERE NOT EXISTS (SELECT 1 FROM "SessionType" WHERE "durationMinutes" = 60);
