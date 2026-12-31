import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

import { openStepTwo } from "./booking-flow";
import { paymentCount, releaseHold, setHoldSecondsLeft } from "./seed";

// App level checks for booking step 4, "payment" (spec 0009, AC-14). The
// Razorpay script is replaced by a fake, so no real checkout window opens. A real
// 10 minute hold cannot be waited out, so a test only helper (e2e/seed.ts) moves
// the hold end. Each test gets its own address and email, as in step 3.

const uniqueAddress = (): string =>
  `10.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}.${1 + Math.floor(Math.random() * 250)}`;
const uniqueEmail = (): string => `e2e-${crypto.randomUUID()}@example.com`;
const SCRIPT_URL = "https://checkout.razorpay.com/v1/checkout.js";

const FAKE_RAZORPAY = `
  window.__rz = { opened: 0, listeners: {}, options: undefined };
  window.Razorpay = function (options) {
    window.__rz.options = options;
    this.open = function () { window.__rz.opened++; };
    this.on = function (event, listener) { window.__rz.listeners[event] = listener; };
  };
`;

async function useFakeRazorpay(page: Page) {
  const requested: string[] = [];
  page.on("request", (request) => {
    if (request.url().includes("checkout.razorpay.com")) {
      requested.push(request.url());
    }
  });
  await page.route(SCRIPT_URL, (route) =>
    route.fulfill({
      contentType: "application/javascript",
      body: FAKE_RAZORPAY,
    }),
  );
  return requested;
}

// Holds made by this worker's current test, released after it.
const held: string[] = [];
test.afterEach(async () => {
  await Promise.all(held.splice(0).map((token) => releaseHold(token)));
});

/// Picks a random open time, so parallel tests do not fight over the first one.
async function pickRandomTime(page: Page) {
  const times = page.getByRole("radio");
  await expect(times.first()).toBeVisible();
  const index = Math.floor(Math.random() * (await times.count()));
  await times.nth(index).check({ force: true });
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page).toHaveURL(/step=details/);
}

/// Holds a time through step 3 and lands on the pay screen.
async function reachPayScreen(page: Page): Promise<string> {
  await openStepTwo(page);
  await pickRandomTime(page);
  await page.waitForLoadState("networkidle");
  await page.getByLabel(/What should she call you\?/).fill("Asha Verma");
  await page.getByLabel(/^Email/).fill(uniqueEmail());
  await page.getByRole("checkbox").first().check();
  await page.getByRole("checkbox").last().check();
  await page.getByRole("button", { name: "Continue to payment" }).click();
  await expect(page).toHaveURL(/\/booking\/[0-9a-f-]{36}$/, {
    timeout: 20_000,
  });
  await expect(
    page.getByRole("heading", { level: 1, name: "Last step." }),
  ).toBeVisible();
  const token = page.url().split("/booking/")[1] ?? "";
  held.push(token);
  return token;
}

const payButton = (page: Page) => page.getByRole("button", { name: /^Pay ₹/ });

test.describe("step 4 with scripts", () => {
  test.beforeEach(async ({ context }) => {
    await context.setExtraHTTPHeaders({ "x-forwarded-for": uniqueAddress() });
  });

  test("arriving shows the summary and loads nothing from Razorpay (AC-1, AC-2, AC-6, AC-10)", async ({
    page,
  }) => {
    const requested = await useFakeRazorpay(page);
    const token = await reachPayScreen(page);

    // No auto open flag from step 3, and no Razorpay request on arrival.
    expect(page.url()).not.toContain("pay=1");
    await expect(payButton(page)).toBeEnabled();
    await expect(page.getByText("Asha", { exact: true })).toBeVisible();
    await expect(page.getByText(/^GST \(\d+%\)$/)).toBeVisible();
    await expect(page.getByText("Total")).toBeVisible();
    await expect(
      page.getByText(/We're holding .* for you for \d+:\d\d more/),
    ).toBeVisible();
    await expect(
      page.getByText(/Full refund if you cancel \d+ hours or more before\./),
    ).toBeVisible();
    expect(requested).toEqual([]);
    expect(await paymentCount(token)).toBe(0);

    // The name is in the page body only, never the title or the address.
    expect(await page.title()).not.toContain("Asha");
    expect(page.url()).not.toContain("Asha");

    // A stray ?pay=1 changes nothing.
    await page.goto(`/booking/${token}?pay=1`);
    await expect(payButton(page)).toBeVisible();
    expect(requested).toEqual([]);
  });

  test("a press opens the window once, a double press makes one order, and success only navigates (AC-6)", async ({
    page,
  }) => {
    await useFakeRazorpay(page);
    const token = await reachPayScreen(page);

    await payButton(page).dblclick();
    await expect
      .poll(() => page.evaluate(() => window.__rz?.opened ?? 0))
      .toBe(1);
    expect(await paymentCount(token)).toBe(1);

    await page.evaluate(() => window.__rz.options?.handler());
    await expect(page).toHaveURL(/\?paid=1$/);
    await expect(
      page.getByRole("heading", { level: 1, name: "Almost there" }),
    ).toBeVisible();
    // The name is on the waiting screen only, never on the processing view.
    await expect(page.getByText("Asha", { exact: true })).toHaveCount(0);
    // The browser never confirmed anything: the booking is still not confirmed.
    await expect(page.getByText("Your session is booked")).toHaveCount(0);
  });

  test("a failed payment keeps the hold and lets the visitor try again (AC-7)", async ({
    page,
  }) => {
    await useFakeRazorpay(page);
    const token = await reachPayScreen(page);

    await payButton(page).click();
    await expect
      .poll(() => page.evaluate(() => window.__rz?.opened ?? 0))
      .toBe(1);
    await page.evaluate(() => window.__rz.listeners["payment.failed"]?.());
    await page.evaluate(() => window.__rz.listeners["payment.failed"]?.());
    // Nothing shows while the window is open.
    await expect(page.getByText(/That payment didn't go through/)).toHaveCount(
      0,
    );
    await page.evaluate(() => window.__rz.options?.modal.ondismiss());
    await expect(
      page.getByText(
        "That payment didn't go through. You can try again before the time runs out.",
      ),
    ).toHaveCount(1);

    await expect(payButton(page)).toBeEnabled();
    await payButton(page).click();
    await expect
      .poll(() => page.evaluate(() => window.__rz?.opened ?? 0))
      .toBe(2);
    expect(await paymentCount(token)).toBe(1);

    // Closing the window with no failure returns the button silently.
    await page.evaluate(() => window.__rz.options?.modal.ondismiss());
    await expect(payButton(page)).toBeEnabled();
  });

  test("a script that fails to load shows a retry (AC-6)", async ({ page }) => {
    await page.route(SCRIPT_URL, (route) => route.abort());
    await reachPayScreen(page);
    await payButton(page).click();
    await expect(
      page.getByText(
        "Payment couldn't load. Check your connection and try again.",
      ),
    ).toBeVisible();
    await expect(page.getByRole("button", { name: "Try again" })).toBeEnabled();
  });

  test("Pay closes near the end and the screen swaps to hold ended at zero without a reload (AC-3, AC-4, AC-5)", async ({
    page,
  }) => {
    await useFakeRazorpay(page);
    const token = await reachPayScreen(page);
    await setHoldSecondsLeft(token, 65);
    await page.reload();
    await expect(payButton(page)).toBeEnabled();

    // 65 seconds left: Pay closes when 62 are left, a few seconds from now.
    await expect(payButton(page)).toBeDisabled({ timeout: 15_000 });
    await expect(
      page.getByText("There isn't enough time left to pay safely."),
    ).toBeVisible();
    await expect(
      page.getByRole("link", { name: "Pick another time" }),
    ).toBeVisible();

    // A fresh server number is taken, and the view only moves forward.
    await setHoldSecondsLeft(token, 4);
    await page.evaluate(() =>
      document.dispatchEvent(new Event("visibilitychange")),
    );
    await expect(
      page.getByRole("heading", {
        level: 1,
        name: "This session is not booked",
      }),
    ).toBeVisible({ timeout: 15_000 });
    await expect(page.getByRole("button", { name: /^Pay/ })).toHaveCount(0);
    await expect(page.getByText("Asha", { exact: true })).toHaveCount(0);
    // The end is announced to a screen reader: the status region has to survive
    // the swap, or the text is never read out (AC-12).
    await expect(
      page.locator('[role="status"]', { hasText: /^The hold has ended\.$/ }),
    ).toHaveCount(1);
  });

  test("a first load with the hold already inside the cutoff or past zero (AC-5)", async ({
    page,
  }) => {
    const requested = await useFakeRazorpay(page);
    const token = await reachPayScreen(page);

    await setHoldSecondsLeft(token, 30);
    await page.reload();
    await expect(payButton(page)).toBeDisabled();

    await setHoldSecondsLeft(token, -5);
    await page.reload();
    await expect(
      page.getByRole("heading", {
        level: 1,
        name: "This session is not booked",
      }),
    ).toBeVisible();
    expect(requested).toEqual([]);
  });

  test("passes axe in light and dark, and has no horizontal scroll at 375px and 1280px (AC-12)", async ({
    page,
  }) => {
    await useFakeRazorpay(page);
    await reachPayScreen(page);
    for (const scheme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      const result = await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"])
        .analyze();
      expect(result.violations, scheme).toEqual([]);
    }
    for (const width of [375, 1280]) {
      await page.setViewportSize({ width, height: 800 });
      const scroll = await page.evaluate(() => ({
        scroll: document.documentElement.scrollWidth,
        client: document.documentElement.clientWidth,
      }));
      expect(scroll.scroll, `width ${width}`).toBeLessThanOrEqual(
        scroll.client,
      );
    }
    const box = await payButton(page).boundingBox();
    expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
  });

  test("the headers keep the page out of caches and the token out of Referer (AC-10)", async ({
    page,
  }) => {
    await useFakeRazorpay(page);
    const token = await reachPayScreen(page);
    const response = await page.goto(`/booking/${token}`);
    expect(response?.headers()["cache-control"]).toContain("no-store");
    expect(response?.headers()["referrer-policy"]).toBe("strict-origin");
  });
});

test.describe("step 4 without scripts", () => {
  test("the summary, the Back link and the notice render, with a held until time (AC-11)", async ({
    browser,
  }) => {
    // Hold a time with scripts on, then open the pay page with them off.
    const withScripts = await browser.newContext({
      extraHTTPHeaders: { "x-forwarded-for": uniqueAddress() },
    });
    const first = await withScripts.newPage();
    const token = await reachPayScreen(first);
    await withScripts.close();

    const context = await browser.newContext({ javaScriptEnabled: false });
    const page = await context.newPage();
    await page.goto(`/booking/${token}`);
    await expect(
      page.getByRole("heading", { level: 1, name: "Last step." }),
    ).toBeVisible();
    await expect(page.getByRole("link", { name: "Back" })).toBeVisible();
    const html = await page.content();
    expect(html).toMatch(
      /Payment needs JavaScript\. Please turn it on and reload\./,
    );
    expect(html).toMatch(/for you until \d\d:\d\d IST/);
    expect(html).not.toMatch(/http-equiv="refresh"/i);
    await context.close();
  });
});

declare global {
  interface Window {
    __rz: {
      opened: number;
      listeners: Record<string, () => void>;
      options:
        { handler: () => void; modal: { ondismiss: () => void } } | undefined;
    };
  }
}
