import { describe, expect, it } from "vitest";
import { renderConfirmationEmail } from "./confirmation-email";

const base = {
  startsAt: new Date("2030-01-01T04:30:00Z"),
  timeZone: "Asia/Kolkata",
  meetLink: "https://meet.google.com/abc-defg-hij",
  statusUrl: "https://hearme.test/booking/tok",
  termsUrl: "https://hearme.test/terms",
};

describe("renderConfirmationEmail", () => {
  it("shows IST, the Meet link and the status link", () => {
    const { text } = renderConfirmationEmail(base);
    expect(text).toContain("10:00");
    expect(text).toContain(base.meetLink);
    expect(text).toContain(base.statusUrl);
    expect(text).not.toContain("your time");
  });
  it("carries the crisis notice and the link to the Service terms (spec 0005, AC-12)", () => {
    const { text } = renderConfirmationEmail(base);
    expect(text).toContain("not an emergency service");
    expect(text).toContain("Service terms: https://hearme.test/terms");
  });
  it("adds the client's own time zone when it differs", () => {
    const { text } = renderConfirmationEmail({
      ...base,
      timeZone: "America/New_York",
    });
    expect(text).toContain("When (your time)");
    expect(text).toMatch(/11:30/);
  });
  it("says the link is coming when there is none, and is deterministic", () => {
    const input = { ...base, meetLink: undefined };
    const a = renderConfirmationEmail(input);
    expect(a.text).toContain("not ready yet");
    expect(renderConfirmationEmail(input)).toEqual(a);
  });
});
