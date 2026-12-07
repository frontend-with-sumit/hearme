"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

const REFRESH_EVERY_MS = 2_000;
const GIVE_UP_AFTER_MS = 120_000;

/// Re-reads the status page every 2 seconds for up to 2 minutes while the
/// booking is not in a final state (spec 0004, AC-13). When it gives up it shows
/// `giveUpMessage`, which the page words per state so it never promises an email
/// that will not come (an unpaid visitor gets none). Without a message it just
/// stops. Mount it with a `key` per state so the clock restarts.
export function StatusRefresher({ giveUpMessage }: { giveUpMessage?: string }) {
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

  return gaveUp && giveUpMessage ? (
    <p role="status" className="text-helper text-muted-foreground">
      {giveUpMessage}
    </p>
  ) : undefined;
}
