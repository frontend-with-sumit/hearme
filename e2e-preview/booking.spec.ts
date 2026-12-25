import { expect, test } from "@playwright/test";
import { Pool } from "pg";

import { findPlaintext } from "../scripts/privacy-scan";

/// The core booking thread on the deployed preview (spec 0004, AC-15): pick a
/// slot, pay in Razorpay's real test checkout, land on CONFIRMED with a Meet
/// link, find the email through the Resend API, and see a second attempt at the
/// same slot rejected. Needs PREVIEW_URL, DIRECT_URL (the preview Neon branch),
/// RESEND_API_KEY and E2E_EMAIL_RECIPIENT (the Resend account owner's address,
/// the only one the test sender delivers to).

const required = (name: string): string => {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is required for the preview proof`);
  return value;
};

const NAME = "Preview Tester";
const TEST_CARD = "5267318187975449";

test("a visitor books, pays, is confirmed, gets the email, and the slot is then taken", async ({
  page,
}) => {
  const email = required("E2E_EMAIL_RECIPIENT");
  const resendKey = required("RESEND_API_KEY");
  const startedAt = Date.now();

  // Free the seeded slots: cancel every earlier preview booking first.
  const directUrl = required("DIRECT_URL");
  // The cleanup below cancels every booking, so refuse any other database.
  expect(
    new URL(directUrl).hostname,
    "DIRECT_URL is not the preview database",
  ).toBe(required("PREVIEW_DB_HOST"));
  const pool = new Pool({ connectionString: directUrl });
  try {
    await pool.query(
      `UPDATE "Booking" SET "status" = 'CANCELLED', "cancelledBy" = 'SYSTEM',
              "cancelledAt" = now(), "updatedAt" = now()
       WHERE "status" IN ('HELD', 'CONFIRMED')`,
    );

    // First attempt: the first open time, through steps 1 and 2.
    await page.goto("/book");
    await page.getByRole("radio").first().check({ force: true });
    await page.getByRole("button", { name: "Choose a time" }).click();
    const firstSlot = page.getByRole("radio").first();
    const slotLabel = await firstSlot.evaluate(
      (el) => el.closest("label")?.textContent ?? "",
    );
    await firstSlot.check({ force: true });
    await page.getByRole("button", { name: "Continue" }).click();
    await expect(page).toHaveURL(/step=details/);
    const detailsUrl = page.url();
    await page.getByLabel("Preferred name").fill(NAME);
    await page.getByLabel("Email").fill(email);
    await page.getByRole("button", { name: "Continue to payment" }).click();

    // Razorpay Standard Checkout opens by itself on /booking/<token>?pay=1.
    await expect(page).toHaveURL(/\/booking\/[^/?]+/);
    const checkout = page.frameLocator("iframe.razorpay-checkout-frame");
    await checkout.getByText("Cards", { exact: false }).first().click();
    await checkout.locator('input[name="card.number"]').fill(TEST_CARD);
    await checkout.locator('input[name="card.expiry"]').fill("12/30");
    await checkout.locator('input[name="card.cvv"]').fill("123");
    await checkout.getByRole("button", { name: /pay/i }).first().click();

    // The test bank page opens in a popup: choose Success.
    const bank = await page.waitForEvent("popup");
    await bank.getByRole("button", { name: /success/i }).click();

    // Only the verified webhook confirms; the page refreshes until it lands.
    await expect(
      page.getByRole("heading", { name: "Your session is booked" }),
    ).toBeVisible({ timeout: 90_000 });
    await expect(
      page.getByRole("link", { name: "Join on Google Meet" }),
    ).toHaveAttribute("href", /^https:\/\/meet\.google\.com\//, {
      timeout: 90_000,
    });

    // The confirmation email, found through the Resend API.
    await expect
      .poll(
        async () => {
          const res = await fetch("https://api.resend.com/emails", {
            headers: { Authorization: `Bearer ${resendKey}` },
          });
          const body = (await res.json()) as {
            data?: { to: string[]; subject: string; created_at: string }[];
          };
          return (body.data ?? []).some(
            (mail) =>
              mail.subject === "Your HearMe session is confirmed" &&
              mail.to.includes(email) &&
              new Date(mail.created_at).getTime() >= startedAt - 60_000,
          );
        },
        { timeout: 90_000, intervals: [3_000] },
      )
      .toBe(true);

    // A second attempt at the same time is refused: the old address no longer
    // finds that time open, so step 2 says so and offers other times.
    await page.goto(detailsUrl);
    await expect(
      page.getByText("That time is no longer available"),
    ).toBeVisible();
    expect(slotLabel).not.toBe("");

    // No plaintext name or email anywhere in the database (AC-3).
    expect(await findPlaintext(pool, [NAME, email])).toEqual([]);
  } finally {
    await pool.end();
  }
});
