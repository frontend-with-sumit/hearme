-- Spec 0007, AC-9: give a deployed database the launch opening hours (Monday to
-- Saturday 10:00 to 13:00 and 15:00 to 18:00 IST, Sunday closed), but only where
-- the hours are still the empty seed value, so edited hours are never touched.
-- The JSON below must equal LAUNCH_WEEKLY_HOURS in
-- src/booking/availability-settings.ts (a test checks this).
UPDATE "AvailabilitySettings"
SET "weeklyHours" = '{"mon":[{"start":"10:00","end":"13:00"},{"start":"15:00","end":"18:00"}],"tue":[{"start":"10:00","end":"13:00"},{"start":"15:00","end":"18:00"}],"wed":[{"start":"10:00","end":"13:00"},{"start":"15:00","end":"18:00"}],"thu":[{"start":"10:00","end":"13:00"},{"start":"15:00","end":"18:00"}],"fri":[{"start":"10:00","end":"13:00"},{"start":"15:00","end":"18:00"}],"sat":[{"start":"10:00","end":"13:00"},{"start":"15:00","end":"18:00"}],"sun":[]}'::jsonb,
    "updatedAt" = CURRENT_TIMESTAMP
WHERE "weeklyHours" = '{}'::jsonb;
