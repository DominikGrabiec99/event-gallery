import { expect, type Page, type TestInfo } from "@playwright/test";

/** Unikalna nazwa wydarzenia per test i projekt (testy działają równolegle na wspólnej bazie). */
export function uniqueEventName(testInfo: TestInfo, base: string): string {
  return `${base} ${testInfo.project.name} ${Date.now().toString(36)}`;
}

/** Tworzy wydarzenie przez formularz admina i zwraca link gościa ze strony udostępniania. */
export async function createEventViaForm(
  page: Page,
  options: { name: string; type?: string; date?: string; activate?: boolean },
): Promise<string> {
  await page.goto("/admin/events/new");
  await page.getByLabel("Nazwa wyświetlana gościom").fill(options.name);
  if (options.type) {
    await page.getByRole("radio", { name: options.type }).click();
  }
  if (options.date) {
    await page.getByLabel(/^Data/).fill(options.date);
  }
  await page
    .getByRole("button", {
      name: options.activate === false ? "Zapisz szkic" : "Utwórz i aktywuj",
    })
    .click();

  await expect(page).toHaveURL(/\/admin\/events\/[0-9a-f-]+\/share$/);
  await expect(
    page.getByRole("heading", { level: 1, name: options.name }),
  ).toBeVisible();
  const guestLink = await page.getByTestId("guest-link").textContent();
  if (!guestLink) throw new Error("Brak linku gościa na stronie udostępniania");
  return guestLink.trim();
}
