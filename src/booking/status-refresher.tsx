"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

const REFRESH_EVERY_MS = 2_000;
const GIVE_UP_AFTER_MS = 120_000;

/// Re-reads the status page every 2 seconds for up to 2 minutes while the
/// booking is not in a final state (spec 0004, AC-13), then tells the visitor
/// an email will follow. Mount it with a `key` per state so the clock restarts.
export function StatusRefresher() {
  const router = useRouter();
  const [gaveUp, setGaveUp] = useState(false);

  useEffect(() => {
    const startedAt = Date.now();
    const timer = setInterval(() => {
      if (Date.now() - startedAt >= GIVE_UP_AFTER_MS) {
        clearInterval(timer);
        setGaveUp(true);
        return;
      }
      router.refresh();
    }, REFRESH_EVERY_MS);
    return () => clearInterval(timer);
  }, [router]);

  return gaveUp ? (
    <p role="status" className="text-helper text-muted-foreground">
      This is taking longer than usual. We will email you as soon as it is done.
    </p>
  ) : undefined;
}
