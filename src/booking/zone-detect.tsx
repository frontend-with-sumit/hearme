"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

const IST_NAMES = new Set(["Asia/Kolkata", "Asia/Calcutta"]);

/// The small client script that suggests the visitor's own time zone (spec 0007,
/// AC-4). Only rendered while the address has no `tz`. It reads the browser
/// zone once and replaces the address with the same page plus `tz=<zone>`, keeps
/// `slot` (an instant) and drops `month` and `date` so the server picks them in
/// the new zone. After the replace `tz` is present, so it cannot loop. It does
/// nothing when a time is already checked in the form. Nothing is stored and no
/// cookie is set.
export function ZoneDetect() {
  const router = useRouter();
  useEffect(() => {
    if (document.querySelector('input[name="slot"]:checked')) return;
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    // IST is what the server already shows, so there is nothing to change.
    if (!zone || IST_NAMES.has(zone)) return;
    const url = new URL(window.location.href);
    if (url.searchParams.has("tz")) return;
    url.searchParams.set("tz", zone);
    url.searchParams.delete("month");
    url.searchParams.delete("date");
    router.replace(`${url.pathname}${url.search}`);
  }, [router]);
  return undefined;
}
