import { Globe } from "lucide-react";

import { Icon } from "@/components/ui/icon";
import { snippets } from "@/legal/content/snippets";

import { timeZoneList } from "./time-zone";

/// The zone line under the times (spec 0007, AC-4): the zone's name, and a native
/// `<details>` "Change" holding a select of every zone and an Update button that
/// submits with GET. It works without scripts. Changing zone keeps `session` (and `hold`) and
/// drops `month`, `date` and `slot`.
export function TimeZoneLine({
  sessionId,
  hold,
  zone,
  label,
}: {
  sessionId: string;
  hold: string | undefined;
  zone: string;
  /// "India Standard Time (IST)" or "Eastern Standard Time (UTC−05:00)".
  label: string;
}) {
  return (
    <details className="group">
      <summary className="text-muted-foreground flex min-h-11 cursor-pointer list-none items-center gap-2 text-[0.8125rem] [&::-webkit-details-marker]:hidden">
        <Icon icon={Globe} size={16} />
        <span>{label} &middot;</span>
        <span className="text-primary font-semibold underline underline-offset-4">
          {snippets.zoneChange}
        </span>
      </summary>
      <form
        method="get"
        action="/book"
        className="mt-2 flex flex-wrap items-center gap-2"
      >
        <input type="hidden" name="step" value="time" />
        <input type="hidden" name="session" value={sessionId} />
        {hold ? <input type="hidden" name="hold" value={hold} /> : undefined}
        <label className="sr-only" htmlFor="zone-select">
          {snippets.zoneSelectLabel}
        </label>
        <select
          id="zone-select"
          name="tz"
          defaultValue={zone}
          className="bg-card text-card-foreground border-input rounded-control h-11 min-w-0 flex-1 border-[1.5px] px-3 text-[0.9375rem]"
        >
          {timeZoneList(zone).map((name) => (
            <option key={name} value={name}>
              {name.replaceAll("_", " ")}
            </option>
          ))}
        </select>
        <button
          type="submit"
          className="border-input text-foreground hover:bg-secondary touch-target text-button-small h-11 rounded-full border-[1.5px] px-5"
        >
          {snippets.zoneUpdate}
        </button>
      </form>
    </details>
  );
}
