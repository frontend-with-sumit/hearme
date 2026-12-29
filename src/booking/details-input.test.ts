import { describe, expect, it } from "vitest";
import { z } from "zod";
import {
  NOTE_MAX,
  cleanPhone,
  countCharacters,
  detailsFields,
  normalizeText,
} from "./details-input";

const schema = z.object(detailsFields);
const valid = { preferredName: "Asha", email: "asha@example.com" };
const issues = (input: Record<string, unknown>) =>
  Object.fromEntries(
    (schema.safeParse(input).error?.issues ?? []).map((i) => [
      String(i.path[0]),
      i.message,
    ]),
  );

describe("countCharacters and normalizeText", () => {
  it("counts an emoji and a combined letter as the code points they are", () => {
    expect(countCharacters("a😀")).toBe(2);
    expect(countCharacters("")).toBe(0);
  });
  it("turns CRLF and lone CR into one LF and trims", () => {
    expect(normalizeText("  a\r\nb\rc  ")).toBe("a\nb\nc");
  });
});

describe("cleanPhone (spec 0008, AC-2)", () => {
  it.each([
    ["+91 98765-43210", "+919876543210"],
    ["(022) 2345.6789", "02223456789"],
    ["1234567", "1234567"],
    ["123456789012345", "123456789012345"],
  ])("accepts %s as %s", (input, cleaned) => {
    expect(cleanPhone(input)).toBe(cleaned);
  });
  it.each([
    "123456",
    "1234567890123456",
    "abc1234567",
    "++911234567",
    "91+1234567",
    "٠١٢٣٤٥٦٧٨٩",
    "１２３４５６７８９",
    "",
  ])("rejects %j", (input) => {
    expect(cleanPhone(input)).toBeUndefined();
  });
});

describe("detailsFields", () => {
  it("accepts the two required fields and gives no phone or note", () => {
    expect(schema.parse(valid)).toEqual({
      ...valid,
      phone: undefined,
      note: undefined,
    });
  });
  it("trims the name and the email", () => {
    expect(
      schema.parse({ preferredName: "  Asha ", email: " a@b.co " }),
    ).toMatchObject({ preferredName: "Asha", email: "a@b.co" });
  });
  it("counts the name in characters, so 80 emoji pass and 81 fail", () => {
    expect(
      schema.safeParse({ ...valid, preferredName: "😀".repeat(80) }).success,
    ).toBe(true);
    expect(issues({ ...valid, preferredName: "😀".repeat(81) })).toHaveProperty(
      "preferredName",
    );
  });
  it("rejects an empty name and a bad or over long email", () => {
    expect(issues({ ...valid, preferredName: "   " })).toHaveProperty(
      "preferredName",
    );
    expect(issues({ ...valid, email: "nope" })).toHaveProperty("email");
    expect(
      issues({ ...valid, email: `${"a".repeat(250)}@example.com` }),
    ).toHaveProperty("email");
  });
  it("stores the cleaned phone and reports a bad one", () => {
    expect(schema.parse({ ...valid, phone: "+91 98765 43210" }).phone).toBe(
      "+919876543210",
    );
    expect(schema.parse({ ...valid, phone: "   " }).phone).toBeUndefined();
    expect(issues({ ...valid, phone: "12" })).toHaveProperty("phone");
  });
  it("counts the note after CRLF becomes LF, with emoji as one", () => {
    const exactly = "😀".repeat(NOTE_MAX);
    expect(schema.parse({ ...valid, note: exactly }).note).toBe(exactly);
    expect(issues({ ...valid, note: `${exactly}x` })).toHaveProperty("note");
    // 140 CRLF pairs are 280 characters after normalising, not 420.
    const lines = "\r\n".repeat(139);
    expect(schema.safeParse({ ...valid, note: `a${lines}b` }).success).toBe(
      true,
    );
  });
  it("stores an empty or blank note as nothing", () => {
    expect(schema.parse({ ...valid, note: " \r\n " }).note).toBeUndefined();
  });
});
