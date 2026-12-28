import { expect, type Page } from "@playwright/test";

/// Shared steps for the booking flow specs (spec 0007, AC-13). They never assume
/// a weekday or a fixed hour: step 2 opens on the first date with an open time,
/// so the first time on the page is always a real open one.

/// Picks the first open time on step 2 and presses Continue, landing on the
/// placeholder step 3 with the time fixed in the address.
export async function pickFirstTime(page: Page) {
  const first = page.getByRole("radio").first();
  await expect(first).toBeVisible();
  await first.check({ force: true });
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page).toHaveURL(/step=details/);
}

/// Goes to step 1, picks a session (the first card unless a name is given),
/// presses "Choose a time", and lands on step 2. When the browser is not on IST,
/// the zone script rewrites the address with `tz` and the page re-renders, which
/// drops anything already checked. So this waits for that to finish, and callers
/// can start picking straight away. A test that turns scripts off passes
/// `{ scripts: false }`, because nothing rewrites the address then.
export async function openStepTwo(
  page: Page,
  sessionName?: string,
  options: { scripts?: boolean } = {},
) {
  await page.goto("/book");
  const card = sessionName
    ? page.getByRole("radio", { name: new RegExp(sessionName) })
    : page.getByRole("radio").first();
  await card.check({ force: true });
  await page.getByRole("button", { name: "Choose a time" }).click();
  await expect(page).toHaveURL(/\/book\?step=time&session=/);
  const zone = await page.evaluate(
    () => Intl.DateTimeFormat().resolvedOptions().timeZone,
  );
  if (
    options.scripts !== false &&
    zone !== "Asia/Kolkata" &&
    zone !== "Asia/Calcutta"
  ) {
    await expect(page).toHaveURL(/tz=/);
    await expect(page.getByRole("radio").first()).toBeVisible();
  }
}

/// The whole way to the booking form on step 3.
export async function openBookingForm(page: Page, sessionName?: string) {
  await openStepTwo(page, sessionName);
  await pickFirstTime(page);
}
