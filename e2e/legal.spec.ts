import { randomUUID } from "node:crypto";

import { expect, test, type Page } from "@playwright/test";
import { Client } from "pg";

// App level checks for the legal pages, the footer and the consent box
// (spec 0005, AC-15). The /book checks need a seeded database: they read the
// session type and settings, so CI seeds one before this runs.

const PAGES = [
  { path: "/terms", title: "Service terms" },
  { path: "/privacy", title: "Privacy notice" },
  { path: "/refunds", title: "Refund policy" },
  { path: "/crisis", title: "Urgent help" },
] as const;

/// Goes to step 1, picks the first session and presses "Choose a time", which
/// lands on the booking form (step 2, spec 0006).
async function openBookingForm(page: Page) {
  await page.goto("/book");
  await page.getByRole("radio").first().check({ force: true });
  await page.getByRole("button", { name: "Choose a time" }).click();
  await expect(page).toHaveURL(/\/book\?step=time&session=/);
}

for (const { path, title } of PAGES) {
  test(`${path} has one heading, a draft banner and noindex`, async ({
    page,
    context,
  }) => {
    await page.goto(path);

    await expect(page.locator("h1")).toHaveCount(1);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(title);
    await expect(page.getByText("Draft, not yet reviewed")).toBeVisible();
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute(
      "content",
      /noindex/,
    );
    expect(await context.cookies(), "legal pages set no cookie").toEqual([]);
  });
}

test("the footer on a legal page links to the other documents", async ({
  page,
}) => {
  await page.goto("/terms");
  const legal = page.getByRole("navigation", { name: "Legal" });

  await legal.getByRole("link", { name: "Privacy" }).click();
  await expect(page).toHaveURL(/\/privacy$/);
  // By role, because after a client side navigation Next keeps the previous
  // page's markup in the document, hidden, and hidden headings are not exposed.
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Privacy notice",
  );

  await page
    .getByRole("navigation", { name: "Legal" })
    .getByRole("link", { name: "Refunds" })
    .click();
  await expect(page).toHaveURL(/\/refunds$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Refund policy",
  );
});

test("the urgent help link can be reached and used with the keyboard", async ({
  page,
}) => {
  await page.goto("/terms");

  // Tab until the link is focused; the page has only a few focusable things.
  const link = page.getByRole("link", { name: "Need urgent help?" });
  for (let presses = 0; presses < 30; presses += 1) {
    if (await link.evaluate((el) => el === document.activeElement)) break;
    await page.keyboard.press("Tab");
  }
  await expect(link).toBeFocused();
  await page.keyboard.press("Enter");

  await expect(page).toHaveURL(/\/crisis$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Urgent help",
  );
});

test.describe("the booking pages", () => {
  const bookingId = randomUUID();
  const joinToken = randomUUID();

  // A real held booking, so the status page renders in full. Inserted straight
  // into the database, because the form cannot make one without calling
  // Razorpay. The contact details are left empty: the status page never reads
  // them, and no real person's data belongs in a test row.
  test.beforeAll(async () => {
    const client = new Client({ connectionString: process.env.DATABASE_URL });
    await client.connect();
    try {
      const sessionType = (
        await client.query(
          'SELECT "id", "priceInPaise", "gstRatePercent" FROM "SessionType" WHERE "isBookable" ORDER BY "sortOrder" LIMIT 1',
        )
      ).rows[0];
      const policy = (
        await client.query(
          'SELECT "id" FROM "CancellationPolicy" ORDER BY "effectiveFrom" DESC LIMIT 1',
        )
      ).rows[0];
      if (!sessionType || !policy) {
        throw new Error("The database is not seeded: run prisma db seed");
      }
      // A random day far ahead, so it never overlaps a real or another test slot.
      const starts = new Date(Date.UTC(2100, 0, 1) + Math.random() * 3e11);
      const ends = new Date(starts.getTime() + 30 * 60_000);
      await client.query(
        `INSERT INTO "Booking" (
           "id", "timeRange", "blockedRange", "status", "holdExpiresAt",
           "clientName", "clientEmail", "emailLookupHmac",
           "sessionTypeId", "cancellationPolicyId", "priceInPaise", "gstRatePercent",
           "timeZone", "consentVersion", "joinToken", "manageTokenVersion",
           "calendarSyncStatus", "rescheduleCount", "createdAt", "updatedAt"
         ) VALUES (
           $1, tstzrange($2::timestamptz, $3::timestamptz, '[)'),
           tstzrange($2::timestamptz, $3::timestamptz, '[)'), 'HELD',
           now() + interval '10 minutes', '{}'::jsonb, '{}'::jsonb, 'e2e',
           $4, $5, $6, $7, 'Asia/Kolkata', 'e2e', $8, 0, 'PENDING', 0, now(), now()
         )`,
        [
          bookingId,
          starts.toISOString(),
          ends.toISOString(),
          sessionType.id,
          policy.id,
          sessionType.priceInPaise,
          sessionType.gstRatePercent,
          joinToken,
        ],
      );
    } finally {
      await client.end();
    }
  });

  test.afterAll(async () => {
    const client = new Client({ connectionString: process.env.DATABASE_URL });
    await client.connect();
    try {
      await client.query('DELETE FROM "Booking" WHERE "id" = $1', [bookingId]);
    } finally {
      await client.end();
    }
  });

  test("show the footer and the crisis notice", async ({ page }) => {
    for (const path of ["/book", `/booking/${joinToken}`]) {
      await page.goto(path);
      await expect(
        page.getByRole("navigation", { name: "Legal" }),
        path,
      ).toBeVisible();
      await expect(
        page.getByRole("link", { name: "Need urgent help?" }),
        path,
      ).toBeVisible();
      await expect(
        page.getByRole("region", { name: "If you need help right now" }),
        path,
      ).toBeVisible();
    }
  });

  test("keep the footer even when the booking is not found", async ({
    page,
  }) => {
    await page.goto("/booking/not-a-real-token");
    await expect(page.getByRole("navigation", { name: "Legal" })).toBeVisible();
  });
});

test("the sitemap lists no draft document and robots points at it", async ({
  request,
}) => {
  const sitemap = await (await request.get("/sitemap.xml")).text();
  expect(sitemap).not.toMatch(/\/(terms|privacy|refunds|crisis)</);

  const robots = await (await request.get("/robots.txt")).text();
  expect(robots).toMatch(/Allow: \//);
  expect(robots).toMatch(/Sitemap: .*\/sitemap\.xml/);
});

test.describe("the consent box on /book", () => {
  const MESSAGE = "Please confirm you are 18 or over and accept the terms.";

  test("opens the two documents in a new tab", async ({ page }) => {
    await openBookingForm(page);

    for (const [name, href] of [
      ["Service terms", "/terms"],
      ["Privacy notice", "/privacy"],
    ] as const) {
      const link = page.getByRole("link", { name: new RegExp(name) });
      await expect(link).toHaveAttribute("href", href);
      await expect(link).toHaveAttribute("target", "_blank");
      await expect(link).toContainText("(opens in a new tab)");
    }
  });

  test("an unticked box blocks the booking with a visible error and keeps what was typed", async ({
    page,
  }) => {
    await openBookingForm(page);
    await expect(page.getByRole("checkbox")).not.toBeChecked();

    await page.getByRole("radio").first().check({ force: true });
    await page.getByLabel("Preferred name").fill("Asha");
    await page.getByLabel("Email").fill("asha@example.com");
    await page.getByRole("button", { name: "Continue to payment" }).click();

    await expect(
      page.getByRole("alert").filter({ hasText: MESSAGE }),
    ).toBeVisible();
    await expect(page.getByRole("checkbox")).toHaveAttribute(
      "aria-invalid",
      "true",
    );
    await expect(page).toHaveURL(/\/book\?step=time&session=/);
    // The visitor does not have to start again.
    await expect(page.getByLabel("Preferred name")).toHaveValue("Asha");
    await expect(page.getByLabel("Email")).toHaveValue("asha@example.com");
    await expect(page.getByRole("radio").first()).toBeChecked();
  });

  test("a ticked box stays ticked after the server rejects the form", async ({
    page,
  }) => {
    await openBookingForm(page);
    await page.getByRole("radio").first().check({ force: true });
    await page.getByLabel("Preferred name").fill("Asha");
    await page.getByLabel("Email").fill("asha@example.com");
    await page.getByRole("checkbox").click();
    // A stale version makes the server say no, without creating anything.
    await page.evaluate(() => {
      const field = document.querySelector<HTMLInputElement>(
        'input[name="consentVersion"]',
      );
      if (field) field.value = "2020-01-01";
    });
    await page.getByRole("button", { name: "Continue to payment" }).click();

    await expect(page.getByText("Our terms were updated")).toBeVisible();
    await expect(page.getByRole("checkbox")).toBeChecked();
  });
});
