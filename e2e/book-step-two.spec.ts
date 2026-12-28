import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

import { openStepTwo, pickFirstTime } from "./booking-flow";

// App level checks for booking step 2, "date and time" (spec 0007, AC-13). They
// read the seeded session types and hours, and never assume a weekday or a fixed
// hour: the page opens on the first date with an open time.

const CHOOSE_TIME = "Please choose a time.";
const GONE = "That time is no longer available. Please choose another.";

const sessionIdOf = (page: Page): string =>
  new URL(page.url()).searchParams.get("session") ?? "";

test("shows step 2: one heading, the calendar, the day's times and the footer note", async ({
  page,
}) => {
  await openStepTwo(page);

  await expect(page.locator("h1")).toHaveCount(1);
  await expect(
    page.getByRole("heading", { level: 1, name: "When suits you?" }),
  ).toBeVisible();
  await expect(page.getByText("2/4", { exact: true })).toBeVisible();
  await expect(
    page.getByRole("link", { name: /times available/ }).first(),
  ).toBeVisible();
  await expect(page.locator('[aria-current="date"]')).toHaveCount(1);
  expect(await page.getByRole("radio").count()).toBeGreaterThan(0);
  await expect(page.getByRole("radio", { checked: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Continue" })).toBeEnabled();
  await expect(
    page.getByText(
      "Only open times are shown. Nothing from her calendar is visible to you.",
    ),
  ).toBeVisible();
});

test("picks a day and a time, and lands on step 3 with that time fixed", async ({
  page,
}) => {
  await openStepTwo(page);
  const otherDay = page
    .getByRole("link", { name: /times available/ })
    .and(page.locator(":not([aria-current])"))
    .first();
  if ((await otherDay.count()) > 0) {
    await otherDay.click();
    await expect(page.locator('[aria-current="date"]')).toHaveCount(1);
  }
  const time = page.getByRole("radio").last();
  const value = await time.getAttribute("value");
  await time.check({ force: true });
  await page.getByRole("button", { name: "Continue" }).click();

  await expect(page).toHaveURL(/step=details/);
  await expect(page.getByText("3/4", { exact: true })).toBeVisible();
  await expect(page.locator('input[name="slotStart"]')).toHaveValue(
    value ?? "never",
  );
  await expect(page.getByText("Your time", { exact: true })).toBeVisible();
  await expect(page.locator('input[name="timeZone"]')).not.toHaveValue("");
  // The Back link returns to step 2 with the time kept.
  await page.getByRole("link", { name: "Back" }).click();
  await expect(page).toHaveURL(/step=time/);
  await expect(page.getByRole("radio", { checked: true })).toHaveAttribute(
    "value",
    value ?? "never",
  );
});

test("Continue with no time shows the message and moves focus to it", async ({
  page,
}) => {
  await openStepTwo(page);
  // Wait for the page script, which is what moves focus to the message.
  await page.waitForLoadState("networkidle");
  await page.getByRole("button", { name: "Continue" }).click();

  const alert = page.getByRole("alert").filter({ hasText: CHOOSE_TIME });
  await expect(alert).toBeVisible();
  await expect(alert).toBeFocused();
  await expect(page).toHaveURL(/step=time/);
  await expect(page.locator("#time-choice")).toHaveAttribute(
    "aria-invalid",
    "true",
  );
  await page.getByRole("radio").first().check({ force: true });
  await expect(alert).toBeHidden();
});

test("bad address values never error", async ({ page }) => {
  await openStepTwo(page);
  const id = sessionIdOf(page);
  const base = `/book?step=time&session=${id}`;

  for (const query of [
    "&month=nonsense",
    "&month=1999-01",
    "&date=2026-02-30",
    "&date=2000-01-01",
    "&tz=Mars/Olympus",
    "&date=2026-12-30&date=garbage",
    "&month=2026-12&month=bad",
  ]) {
    const response = await page.goto(base + query);
    expect(response?.status(), query).toBe(200);
    await expect(
      page.getByRole("heading", { level: 1, name: "When suits you?" }),
      query,
    ).toBeVisible();
    await expect(page.locator('[aria-current="date"]'), query).toHaveCount(1);
  }

  for (const slot of [
    "garbage",
    "2000-01-01T10:00:00Z",
    "2100-01-01T04:30:00Z",
  ]) {
    const response = await page.goto(`${base}&slot=${slot}`);
    expect(response?.status(), slot).toBe(200);
    await expect(
      page.getByRole("alert").filter({ hasText: GONE }),
      slot,
    ).toBeVisible();
    await expect(page.getByRole("radio", { checked: true })).toHaveCount(0);
  }

  // A details address with no usable time falls back to step 2 with a message.
  await page.goto(`/book?step=details&session=${id}`);
  await expect(
    page.getByRole("alert").filter({ hasText: CHOOSE_TIME }),
  ).toBeVisible();
  await page.goto(`/book?step=details&session=${id}&slot=garbage`);
  await expect(page.getByRole("alert").filter({ hasText: GONE })).toBeVisible();
  // A bad session still follows step 1's rules.
  await page.goto("/book?step=details&session=not-a-uuid");
  await expect(page.getByText("1/4", { exact: true })).toBeVisible();
});

test("changing the time zone keeps the session and shows the new zone", async ({
  page,
}) => {
  await openStepTwo(page);
  const id = sessionIdOf(page);
  await page.getByText("Change", { exact: true }).click();
  await page.getByLabel("Your time zone").selectOption("America/New_York");
  await page.getByRole("button", { name: "Update" }).click();

  await expect(page).toHaveURL(/tz=America%2FNew_York/);
  const url = new URL(page.url());
  expect(url.searchParams.get("session")).toBe(id);
  for (const dropped of ["month", "date", "slot"]) {
    expect(url.searchParams.has(dropped), dropped).toBe(false);
  }
  await expect(
    page.getByText(/Eastern (Standard|Daylight) Time \(UTC/),
  ).toBeVisible();
  await expect(page.getByRole("radio").first()).toBeVisible();
});

test.describe("zone suggestion from the browser", () => {
  test.use({ timezoneId: "America/New_York" });

  test("adds tz once and shows the visitor's zone", async ({ page }) => {
    await openStepTwo(page);
    await expect(page).toHaveURL(/tz=America%2FNew_York/);
    await expect(
      page.getByText(/Eastern (Standard|Daylight) Time \(UTC/),
    ).toBeVisible();
    const url = page.url();
    await page.waitForTimeout(500);
    expect(page.url(), "no second change, no loop").toBe(url);
  });
});

test.describe("an Indian browser keeps the address as it is", () => {
  test.use({ timezoneId: "Asia/Kolkata" });

  test("no tz is added", async ({ page }) => {
    await openStepTwo(page);
    await page.waitForTimeout(500);
    expect(page.url()).not.toContain("tz=");
    await expect(page.getByText("India Standard Time (IST)")).toBeVisible();
  });
});

test("arrow keys move the chosen time", async ({ page }) => {
  await openStepTwo(page);
  const radios = page.getByRole("radio");
  await radios.first().focus();
  await page.keyboard.press("ArrowRight");
  await expect(radios.nth(1)).toBeChecked();
  await page.keyboard.press("ArrowDown");
  await expect(radios.nth(1)).not.toBeChecked();
});

test("sets no cookie and asks no other origin for anything", async ({
  page,
  context,
}) => {
  const origin = new URL(
    test.info().project.use.baseURL ?? "http://localhost:3000",
  ).origin;
  const foreign: string[] = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (url.protocol.startsWith("http") && url.origin !== origin) {
      foreign.push(request.url());
    }
  });
  await openStepTwo(page);
  await page.waitForLoadState("networkidle");
  await pickFirstTime(page);

  expect(foreign, "requests to another origin").toEqual([]);
  expect(await context.cookies(), "no cookie").toEqual([]);
});

for (const scheme of ["light", "dark"] as const) {
  test(`step 2 passes axe in ${scheme} mode, also with a time chosen and the message`, async ({
    page,
  }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await openStepTwo(page);
    const id = sessionIdOf(page);
    for (const path of [
      page.url(),
      `/book?step=time&session=${id}&slot=garbage`,
      `/book?step=details&session=${id}`,
    ]) {
      await page.goto(path);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      const results = await new AxeBuilder({ page }).analyze();
      expect(results.violations, `${scheme} ${path}`).toEqual([]);
    }
  });
}

for (const width of [375, 1280]) {
  test(`step 2 has no horizontal scroll at ${width}px and 44px targets`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 800 });
    await openStepTwo(page);
    const overflow = await page.evaluate(
      () =>
        document.documentElement.scrollWidth -
        document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
    for (const target of [
      page.getByRole("link", { name: /times available/ }).first(),
      page.locator("label", { has: page.getByRole("radio") }).first(),
      page.getByRole("button", { name: "Continue" }),
    ]) {
      const box = await target.boundingBox();
      expect(box?.height).toBeGreaterThanOrEqual(44);
      expect(box?.width).toBeGreaterThanOrEqual(44);
    }
  });
}

test.describe("without scripts", () => {
  test.use({ javaScriptEnabled: false });

  test("picks a time, sees the message for no time, changes zone and lands on step 3", async ({
    page,
  }) => {
    await openStepTwo(page, undefined, { scripts: false });

    await page.getByRole("button", { name: "Continue" }).click();
    await expect(
      page.getByRole("alert").filter({ hasText: CHOOSE_TIME }),
    ).toBeVisible();
    await expect(page).toHaveTitle(new RegExp(CHOOSE_TIME));
    await expect(page.locator("#time-choice")).toHaveAttribute(
      "aria-invalid",
      "true",
    );

    await page.getByText("Change", { exact: true }).click();
    await page.getByLabel("Your time zone").selectOption("Pacific/Auckland");
    await page.getByRole("button", { name: "Update" }).click();
    await expect(page).toHaveURL(/tz=Pacific%2FAuckland/);

    await pickFirstTime(page);
    await expect(page.getByText("3/4", { exact: true })).toBeVisible();
    await expect(page.locator('input[name="timeZone"]')).toHaveValue(
      "Pacific/Auckland",
    );
    await expect(page.locator('input[name="slotStart"]')).not.toHaveValue("");
  });

  test("a day link changes the day without scripts", async ({ page }) => {
    await openStepTwo(page, undefined, { scripts: false });
    const links = page.getByRole("link", { name: /times available/ });
    if ((await links.count()) < 2) return;
    const heading = await page.locator("h2").nth(1).textContent();
    await links.last().click();
    await expect(page.locator('[aria-current="date"]')).toHaveCount(1);
    await expect(page.locator("h2").nth(1)).not.toHaveText(heading ?? "");
  });
});
