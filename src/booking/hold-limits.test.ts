import { describe, expect, it, vi } from "vitest";
import type { PrismaClient } from "../generated/prisma/client";
import { holdLimitHit } from "./hold-limits";

/// The database hold caps (spec 0008, AC-8) against a fake that answers the two
/// counts. The Postgres version is in start-booking.integration.test.ts.
const NOW = new Date("2030-01-01T00:00:00.000Z");

const fakeDb = (forEmail: number, total: number) => {
  const count = vi.fn(async (args: { where: { emailLookupHmac?: string } }) =>
    args.where.emailLookupHmac === undefined ? total : forEmail,
  );
  return { db: { booking: { count } } as unknown as PrismaClient, count };
};

describe("holdLimitHit", () => {
  it("is clear below both caps", async () => {
    const { db } = fakeDb(0, 29);
    expect(
      await holdLimitHit(db, { emailLookupHmac: "h", now: NOW }),
    ).toBeUndefined();
  });

  it("names the email cap at 1 live hold, and the total cap at 30", async () => {
    expect(
      await holdLimitHit(fakeDb(1, 1).db, { emailLookupHmac: "h", now: NOW }),
    ).toBe("EMAIL");
    expect(
      await holdLimitHit(fakeDb(0, 30).db, { emailLookupHmac: "h", now: NOW }),
    ).toBe("TOTAL");
  });

  it("counts only live holds and leaves the visitor's own hold out", async () => {
    const { db, count } = fakeDb(0, 0);

    await holdLimitHit(db, {
      emailLookupHmac: "h",
      now: NOW,
      ownBookingId: "own",
    });

    for (const [args] of count.mock.calls) {
      expect(args.where).toMatchObject({
        status: "HELD",
        holdExpiresAt: { gt: NOW },
        id: { not: "own" },
      });
    }
  });

  it("takes other caps when given", async () => {
    expect(
      await holdLimitHit(fakeDb(5, 5).db, {
        emailLookupHmac: "h",
        now: NOW,
        caps: { perEmail: 10, total: 10 },
      }),
    ).toBeUndefined();
  });
});
