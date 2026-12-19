import { connection } from "next/server";
import { Suspense } from "react";

import { generateSlots } from "@/booking/slots";
import { BookingForm } from "@/booking/booking-form";
import { CONSENT_VERSION } from "@/legal/content";
import { CrisisNotice } from "@/legal/crisis-notice";
import { getDb } from "@/shared/db";

export const metadata = { title: "Book a session · HearMe" };

const slotLabel = new Intl.DateTimeFormat("en-IN", {
  timeZone: "Asia/Kolkata",
  weekday: "short",
  day: "numeric",
  month: "short",
  hour: "numeric",
  minute: "2-digit",
});

async function Slots() {
  // Slots depend on the current time and the database, so render per request.
  await connection();
  const sessionType = await getDb().sessionType.findFirst({
    where: { isBookable: true },
    orderBy: { sortOrder: "asc" },
  });
  if (!sessionType) {
    throw new Error("No bookable SessionType: run the database seed");
  }
  const slots = generateSlots(new Date(), sessionType.durationMinutes).map(
    (slot) => ({
      value: slot.startsAt.toISOString(),
      label: slotLabel.format(slot.startsAt),
    }),
  );
  return <BookingForm slots={slots} consentVersion={CONSENT_VERSION} />;
}

/// The one /book page (spec 0004, AC-1). Taken slots stay listed on purpose:
/// the database rejects a second attempt, which is what the e2e run checks.
export default function BookPage() {
  return (
    <div className="mx-auto flex w-full max-w-xl flex-col gap-8 px-6 py-16">
      <h1 className="text-heading-1 font-serif">Book a session</h1>
      <CrisisNotice />
      <Suspense
        fallback={<p className="text-muted-foreground">Loading times…</p>}
      >
        <Slots />
      </Suspense>
    </div>
  );
}
