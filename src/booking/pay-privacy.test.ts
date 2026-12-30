import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/// The privacy rules of the step 4 screen (spec 0009, AC-10, AC-14), checked on
/// the source: the first name stays on the server, and no error or replay tool
/// is set up to carry it.

const read = (path: string) => readFileSync(path, "utf8");
const page = read("src/app/booking/[joinToken]/page.tsx");
const screen = read("src/booking/pay-screen.tsx");

const sourceFiles = (dir: string): string[] =>
  readdirSync(dir).flatMap((entry) => {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return /\.(ts|tsx)$/.test(entry) && !/\.test\.tsx?$/.test(entry)
      ? [path]
      : [];
  });

describe("the first name stays on the server", () => {
  it("is not a prop of the client component", () => {
    const props = screen.slice(
      screen.indexOf("export type PayScreenProps"),
      screen.indexOf("};", screen.indexOf("export type PayScreenProps")),
    );
    expect(props).not.toMatch(/\bname\b/i);
    expect(screen).not.toMatch(/props\.name|firstName|clientName/);
  });

  it("is read only inside the waiting view of the page", () => {
    const waitingView = page.slice(page.indexOf("async function WaitingView"));
    expect(page.match(/readFirstName\(/g)).toHaveLength(2); // the definition and one call
    expect(waitingView).toContain("await readFirstName(");
    // Not in the metadata, the address or any log line.
    expect(page).not.toMatch(/log\./);
    expect(page).not.toMatch(/generateMetadata/);
  });

  it("never reads the email, phone or note", () => {
    expect(page).not.toMatch(/clientEmail|clientPhone|["'`]note["'`]|\bnote:/);
  });

  it("is not placed in a PayScreen prop", () => {
    const usage = page.slice(
      page.indexOf("<PayScreen"),
      page.indexOf(">", page.indexOf("endedGiveUp")),
    );
    expect(usage).not.toMatch(/\bname\b/);
  });
});

describe("error and replay tools", () => {
  it("has no session replay anywhere in the app source or dependencies", () => {
    const files = sourceFiles("src").filter(
      (path) => !path.startsWith("src/generated"),
    );
    for (const path of files) {
      expect(read(path), path).not.toMatch(
        /replayIntegration|replaysSessionSampleRate|session[- ]?replay|rrweb|logrocket|fullstory|hotjar/i,
      );
    }
    const manifest = read("package.json");
    expect(manifest).not.toMatch(
      /rrweb|logrocket|fullstory|hotjar|posthog|@sentry\/replay/i,
    );
  });

  it("sets no Sentry render context or breadcrumb with the name", () => {
    const files = sourceFiles("src");
    for (const path of files) {
      const text = read(path);
      if (/@sentry\//.test(text)) {
        expect(text, path).not.toMatch(/setContext|addBreadcrumb|setUser/);
      }
    }
  });
});
