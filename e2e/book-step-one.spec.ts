import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

// App level checks for booking step 1, "choose a session" (spec 0006, AC-9,
// AC-11, AC-12). They read the seeded session types (30 and 60 minutes), so CI
// seeds the database before this runs. The Sentry browser SDK is not installed,
// so there is no ingest request to exclude from the privacy check.

const CHOOSE_MESSAGE = "Please choose how long you would like to talk.";
const UNAVAILABLE_MESSAGE =
  "That session is not available. Please choose again.";

const cardFor = (page: Page, name: string) =>
  page.getByRole("radio", { name: new RegExp(name) });

/// The minutes between the start and end of the first slot on step 2.
async function firstSlotMinutes(page: Page): Promise<number> {
  const card = page.locator('[data-slot="radio-card"][data-ends-at]').first();
  await expect(card).toBeVisible();
  const [start, end] = await Promise.all([
    card.getAttribute("value"),
    card.getAttribute("data-ends-at"),
  ]);
  return (
    (new Date(end ?? "").getTime() - new Date(start ?? "").getTime()) / 60_000
  );
}

test("shows step 1 with both cards, the labels and nothing chosen", async ({
  page,
}) => {
  await page.goto("/book");

  await expect(page.locator("h1")).toHaveCount(1);
  await expect(
    page.getByRole("heading", {
      level: 1,
      name: "How long would you like to talk?",
    }),
  ).toBeVisible();
  await expect(page.getByText("1/4", { exact: true })).toBeVisible();
  await expect(page.getByText("Step 1 of 4")).toBeAttached();
  await expect(page.getByRole("radio")).toHaveCount(2);
  await expect(page.getByRole("radio", { checked: true })).toHaveCount(0);
  await expect(page.getByText("₹900")).toBeVisible();
  await expect(page.getByText("₹1,600")).toBeVisible();
  await expect(
    page.getByText("30 minutes · one thing off your chest"),
  ).toBeVisible();
  await expect(page.getByText("Before you book")).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Choose a time" }),
  ).toBeEnabled();
  await expect(
    page.getByRole("region", { name: "If you need help right now" }),
  ).toBeVisible();
  // The terms link opens in a new tab and says so.
  const terms = page.getByRole("link", { name: /Read the service terms/ });
  await expect(terms).toHaveAttribute("href", "/terms");
  await expect(terms).toHaveAttribute("target", "_blank");
  await expect(terms).toContainText("(opens in a new tab)");
});

for (const { name, minutes } of [
  { name: "A conversation", minutes: 30 },
  { name: "A longer conversation", minutes: 60 },
]) {
  test(`choosing "${name}" leads to step 2 with ${minutes} minute slots`, async ({
    page,
  }) => {
    await page.goto("/book");
    await cardFor(page, name).check({ force: true });
    await page.getByRole("button", { name: "Choose a time" }).click();

    await expect(page).toHaveURL(/\/book\?step=time&session=[0-9a-f-]{36}$/);
    await expect(page.getByText("2/4", { exact: true })).toBeVisible();
    expect(await firstSlotMinutes(page)).toBe(minutes);
  });
}

test("the Back link on step 2 returns to step 1 with the choice kept", async ({
  page,
}) => {
  await page.goto("/book");
  await cardFor(page, "A longer conversation").check({ force: true });
  await page.getByRole("button", { name: "Choose a time" }).click();
  await expect(page).toHaveURL(/step=time/);

  await page.getByRole("link", { name: "Back" }).click();

  await expect(page).toHaveURL(/\/book\?session=[0-9a-f-]{36}$/);
  await expect(page.getByText("1/4", { exact: true })).toBeVisible();
  await expect(cardFor(page, "A longer conversation")).toBeChecked();
});

test("pressing Choose a time with no choice shows the message and moves focus to it", async ({
  page,
}) => {
  await page.goto("/book");
  await page.getByRole("button", { name: "Choose a time" }).click();

  const alert = page.getByRole("alert").filter({ hasText: CHOOSE_MESSAGE });
  await expect(alert).toBeVisible();
  await expect(alert).toBeFocused();
  await expect(page).toHaveURL(/\/book$/);
  const group = page.getByRole("group", {
    name: "How long would you like to talk?",
  });
  await expect(group).toHaveAttribute("aria-invalid", "true");

  // Choosing a card clears the message.
  await cardFor(page, "A conversation").check({ force: true });
  await expect(alert).toBeHidden();
  await expect(group).not.toHaveAttribute("aria-invalid", "true");
});

test.describe("without scripts", () => {
  test.use({ javaScriptEnabled: false });

  test("no choice: the server shows the message first and in the page title", async ({
    page,
  }) => {
    await page.goto("/book");
    await page.getByRole("button", { name: "Choose a time" }).click();

    await expect(page).toHaveURL(/\/book\?step=time$/);
    await expect(
      page.getByRole("alert").filter({ hasText: CHOOSE_MESSAGE }),
    ).toBeVisible();
    await expect(page).toHaveTitle(new RegExp(CHOOSE_MESSAGE));
    await expect(page.getByRole("group")).toHaveAttribute(
      "aria-invalid",
      "true",
    );
  });

  test("a choice still reaches step 2, and Back keeps it", async ({ page }) => {
    await page.goto("/book");
    await cardFor(page, "A longer conversation").check({ force: true });
    await page.getByRole("button", { name: "Choose a time" }).click();

    await expect(page).toHaveURL(/step=time&session=/);
    expect(await firstSlotMinutes(page)).toBe(60);
    await page.getByRole("link", { name: "Back" }).click();
    await expect(cardFor(page, "A longer conversation")).toBeChecked();
  });
});

test("a bad session value never errors: step 1 opens with a message", async ({
  page,
}) => {
  for (const path of [
    "/book?session=not-a-uuid",
    "/book?step=time&session=not-a-uuid",
    "/book?session=11111111-1111-4111-8111-111111111111",
  ]) {
    const response = await page.goto(path);
    expect(response?.status(), path).toBe(200);
    await expect(
      page.getByRole("alert").filter({ hasText: UNAVAILABLE_MESSAGE }),
      path,
    ).toBeVisible();
    await expect(page.getByRole("radio", { checked: true }), path).toHaveCount(
      0,
    );
  }
});

test("an unknown step is treated as step 1, and the first of a repeated session is used", async ({
  page,
}) => {
  await page.goto("/book?step=payment");
  await expect(page.getByText("1/4", { exact: true })).toBeVisible();

  await page.goto("/book");
  const id = await cardFor(page, "A longer conversation").getAttribute("value");
  await page.goto(`/book?session=${id}&session=not-a-uuid`);
  await expect(cardFor(page, "A longer conversation")).toBeChecked();
});

test("arrow keys move the choice and every card shows a focus ring", async ({
  page,
}) => {
  await page.goto("/book");
  await page.keyboard.press("Tab"); // skip link
  await page.keyboard.press("Tab"); // Back
  await page.keyboard.press("Tab"); // crisis notice has no focusable parts; first card
  const first = cardFor(page, "A conversation");
  await first.focus();
  await page.keyboard.press("ArrowDown");

  await expect(cardFor(page, "A longer conversation")).toBeChecked();
  const label = page.locator("label", {
    has: cardFor(page, "A longer conversation"),
  });
  const outline = await label.evaluate(
    (el) => getComputedStyle(el).outlineStyle,
  );
  expect(outline).toBe("solid");
  const box = await label.boundingBox();
  expect(box?.height).toBeGreaterThanOrEqual(44);
});

for (const scheme of ["light", "dark"] as const) {
  test(`step 1 passes axe in ${scheme} mode, also with a choice and the message`, async ({
    page,
  }) => {
    await page.emulateMedia({ colorScheme: scheme });
    for (const path of ["/book", "/book?step=time", "/book?session=bad"]) {
      await page.goto(path);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      const results = await new AxeBuilder({ page }).analyze();
      expect(results.violations, `${scheme} ${path}`).toEqual([]);
    }
  });
}

for (const width of [375, 1280]) {
  test(`step 1 has no horizontal scroll at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.goto("/book");
    const overflow = await page.evaluate(
      () =>
        document.documentElement.scrollWidth -
        document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
  });
}

test("step 1 sets no cookie and talks only to its own origin", async ({
  page,
  context,
  baseURL,
}) => {
  const origin = new URL(baseURL ?? "http://localhost:3000").origin;
  const foreign: string[] = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (url.protocol.startsWith("http") && url.origin !== origin) {
      foreign.push(request.url());
    }
  });

  await page.goto("/book", { waitUntil: "networkidle" });
  await cardFor(page, "A conversation").check({ force: true });

  expect(foreign, "requests to another origin").toEqual([]);
  expect(await context.cookies(), "no cookie on step 1").toEqual([]);
  expect(page.url()).not.toContain("session=");
});

test("step 2 shows the session error with a link back to step 1 when the session is rejected (AC-5)", async ({
  page,
}) => {
  await page.goto("/book");
  await cardFor(page, "A conversation").check({ force: true });
  await page.getByRole("button", { name: "Choose a time" }).click();
  await expect(page).toHaveURL(/step=time/);

  await page.locator('[data-slot="radio-card"][data-ends-at]').first().click();
  await page.getByLabel("Preferred name").fill("Test Person");
  await page.getByLabel("Email").fill("test.person@example.com");
  await page.getByRole("checkbox").check();
  // A tampered or stale session id: the server must refuse it. Set last,
  // because a re-render of the form (the consent box) would reset the field.
  await page
    .locator('input[name="sessionTypeId"]')
    .evaluate((input: HTMLInputElement) => {
      input.value = "11111111-1111-4111-8111-111111111111";
    });
  await page.getByRole("button", { name: "Continue to payment" }).click();

  const alert = page
    .getByRole("alert")
    .filter({ hasText: UNAVAILABLE_MESSAGE });
  await expect(alert).toBeVisible();
  const link = alert.getByRole("link");
  await expect(link).toHaveAttribute("href", "/book");
  await link.click();
  await expect(page).toHaveURL(/\/book$/);
  await expect(page.getByText("1/4", { exact: true })).toBeVisible();
});
