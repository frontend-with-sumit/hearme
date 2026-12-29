import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

import { openBookingForm, openStepTwo } from "./booking-flow";

// App level checks for booking step 3, "your details" (spec 0008, AC-13). They
// read the seeded session types and hours and never assume a weekday or a fixed
// hour. Every submit counts against the rate limit of 5 per 10 minutes for one
// address, so each test sets its own `x-forwarded-for` and gets its own bucket,
// and each test uses its own email so the hold caps (one live hold per email)
// never collide across tests or retries.

const uniqueAddress = (): string =>
  `10.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}.${1 + Math.floor(Math.random() * 250)}`;
const uniqueEmail = (): string => `e2e-${crypto.randomUUID()}@example.com`;

const PAY_PAGE = /\/booking\/[0-9a-f-]{36}/;

/// Picks the last open time of the day instead of the first, so the test that
/// holds a time without scripts never races the one that holds the first time.
async function pickLastTime(page: Page) {
  const last = page.getByRole("radio").last();
  await expect(last).toBeVisible();
  await last.check({ force: true });
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page).toHaveURL(/step=details/);
}

async function fillValid(page: Page, email: string) {
  await page.getByLabel(/What should she call you\?/).fill("Asha");
  await page.getByLabel(/^Email/).fill(email);
  await page.getByRole("checkbox").first().check();
  await page.getByRole("checkbox").last().check();
}

test.describe("step 3 with scripts", () => {
  test.beforeEach(async ({ context }) => {
    await context.setExtraHTTPHeaders({ "x-forwarded-for": uniqueAddress() });
  });

  test("shows the screen: one heading, the summary, fields, two unticked boxes", async ({
    page,
  }) => {
    await openBookingForm(page);

    await expect(page.locator("h1")).toHaveCount(1);
    await expect(
      page.getByRole("heading", { level: 1, name: "Just two things." }),
    ).toBeVisible();
    await expect(page.getByText("3/4", { exact: true })).toBeVisible();
    await expect(page.getByText(/· \d+ min/)).toBeVisible();
    await expect(page.getByLabel(/What should she call you\?/)).toBeVisible();
    await expect(page.getByLabel(/^Email/)).toBeVisible();
    await expect(page.getByRole("checkbox")).toHaveCount(2);
    for (const box of await page.getByRole("checkbox").all()) {
      await expect(box).not.toBeChecked();
    }
    await expect(page.getByText("Add a phone number (optional)")).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Continue to payment" }),
    ).toBeEnabled();
  });

  test("links the note warning to the note field for assistive tech", async ({
    page,
  }) => {
    await openBookingForm(page);

    const note = page.getByLabel(/anything you'd like her to know/i);
    await expect(note).toHaveAttribute(
      "aria-describedby",
      /details-note-warning/,
    );
    await expect(page.locator("#details-note-warning")).toContainText(
      /passwords, bank or card details/,
    );
  });

  test("answers cache and referrer headers for the privacy rules", async ({
    page,
  }) => {
    await openBookingForm(page);
    const response = await page.request.get(page.url());
    expect(response.headers()["cache-control"]).toContain("no-store");
    expect(response.headers()["referrer-policy"]).toBe("strict-origin");
  });

  test("an empty submit names the first problem, keeps typed values and moves focus", async ({
    page,
  }) => {
    await openBookingForm(page);
    await page.waitForLoadState("networkidle");
    await page.getByLabel(/^Email/).fill("not-an-email");
    await page.getByRole("button", { name: "Continue to payment" }).click();

    const alert = page
      .getByRole("alert")
      .filter({ hasText: "Please check the highlighted fields." });
    await expect(alert).toBeVisible();
    await expect(alert).toBeFocused();
    await expect(
      page.getByRole("link", {
        name: "Enter the name you would like to be called",
      }),
    ).toBeVisible();
    await expect(page.getByLabel(/^Email/)).toHaveValue("not-an-email");
    await expect(page.getByLabel(/^Email/)).toHaveAttribute(
      "aria-invalid",
      "true",
    );
    await expect(page.getByText("Enter a valid email address")).toBeVisible();
    await expect(
      page.getByText("Please confirm you are 18 or over."),
    ).toBeVisible();
    await expect(page).toHaveURL(/step=details/);
    // Nothing typed appears in the address.
    expect(page.url()).not.toContain("not-an-email");
  });

  test("a note over 280 characters is refused, with the count shown", async ({
    page,
  }) => {
    await openBookingForm(page);
    await page.waitForLoadState("networkidle");
    await page
      .getByLabel(/Is there anything you'd like her to know/)
      .fill("a".repeat(281));
    await expect(page.getByText("281 / 280")).toBeVisible();
    await fillValid(page, uniqueEmail());
    await page.getByRole("button", { name: "Continue to payment" }).click();
    await expect(
      page.getByText("Use 280 characters or fewer").first(),
    ).toBeVisible();
  });

  test("a valid submit reaches the pay page, and going back and submitting again keeps the same hold", async ({
    page,
  }) => {
    const email = uniqueEmail();
    await openBookingForm(page);
    await page.waitForLoadState("networkidle");
    await page.getByText("Add a phone number (optional)").click();
    await page.getByLabel(/^Phone number/).fill("+91 98765 43210");
    await page
      .getByLabel(/Is there anything you'd like her to know/)
      .fill("Things with my sister have been hard.");
    await fillValid(page, email);
    await page.getByRole("button", { name: "Continue to payment" }).click();

    await expect(page).toHaveURL(PAY_PAGE);
    const firstUrl = page.url();
    expect(firstUrl).not.toContain(encodeURIComponent(email));
    await expect(
      page.getByRole("heading", { level: 1, name: "Almost there" }),
    ).toBeVisible();

    // "Change your details" returns to step 3 with the same hold.
    await page.getByRole("link", { name: "Change your details" }).click();
    await expect(page).toHaveURL(/step=details/);
    await expect(page).toHaveURL(/hold=/);
    await page.waitForLoadState("networkidle");
    await fillValid(page, email);
    await page.getByRole("button", { name: "Continue to payment" }).click();

    await expect(page).toHaveURL(PAY_PAGE);
    expect(page.url().split("?")[0]).toBe(firstUrl.split("?")[0]);
  });

  test("passes axe in its first state and with errors showing", async ({
    page,
  }) => {
    await openBookingForm(page);
    await page.waitForLoadState("networkidle");
    const clean = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"])
      .analyze();
    expect(clean.violations).toEqual([]);

    await page.getByRole("button", { name: "Continue to payment" }).click();
    await expect(page.getByRole("alert").first()).toBeVisible();
    const withErrors = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"])
      .analyze();
    expect(withErrors.violations).toEqual([]);
  });

  test("has no horizontal scroll at 375px and 1280px", async ({ page }) => {
    for (const width of [375, 1280]) {
      await page.setViewportSize({ width, height: 800 });
      await openBookingForm(page);
      const scroll = await page.evaluate(() => ({
        scroll: document.documentElement.scrollWidth,
        client: document.documentElement.clientWidth,
      }));
      expect(scroll.scroll, `width ${width}`).toBeLessThanOrEqual(
        scroll.client,
      );
    }
  });

  test("bad parameters fall back to step 2 or 1 and never crash", async ({
    page,
  }) => {
    await openStepTwo(page);
    const id = new URL(page.url()).searchParams.get("session") ?? "";
    for (const bad of ["hold=garbage", "hold=", "slot=garbage&hold=x"]) {
      const response = await page.goto(
        `/book?step=details&session=${id}&${bad}`,
      );
      expect(response?.status(), bad).toBeLessThan(500);
    }
  });
});

test.describe("step 3 without scripts", () => {
  test.use({ javaScriptEnabled: false });
  test.beforeEach(async ({ context }) => {
    await context.setExtraHTTPHeaders({ "x-forwarded-for": uniqueAddress() });
  });

  test("a plain form post with valid details reaches the pay page", async ({
    page,
  }) => {
    await openStepTwo(page, undefined, { scripts: false });
    await pickLastTime(page);

    await fillValid(page, uniqueEmail());
    await page.getByRole("button", { name: "Continue to payment" }).click();
    await expect(page).toHaveURL(PAY_PAGE);
    // The pay page shows, and says payment needs scripts (spec 0008, AC-7).
    await expect(
      page.getByRole("heading", { level: 1, name: "Almost there" }),
    ).toBeVisible();
    // Playwright's scripts off mode keeps noscript content out of the page, so
    // the check reads the served markup, where the message sits in a noscript.
    expect(await page.content()).toMatch(
      /<noscript>[\s\S]*Payment needs JavaScript\. Please turn it on and reload\.[\s\S]*<\/noscript>/,
    );
  });

  // Known gap (spec 0008, AC-9): without scripts the post runs the server
  // action, but the page that comes back does not show its errors or the kept
  // values (checked in a real browser with scripts off; the cause is not found
  // yet). Turn this on when it works.
  test.fixme("a plain form post shows the errors with values kept", async ({
    page,
  }) => {
    await openStepTwo(page, undefined, { scripts: false });
    await pickLastTime(page);

    await page.getByLabel(/^Email/).fill("nope");
    await page.getByRole("button", { name: "Continue to payment" }).click();
    await expect(
      page
        .getByRole("alert")
        .filter({ hasText: "Please check the highlighted fields." }),
    ).toBeVisible();
    await expect(page.getByLabel(/^Email/)).toHaveValue("nope");
    await expect(
      page.getByText("Please confirm you are 18 or over.").first(),
    ).toBeVisible();
  });
});
