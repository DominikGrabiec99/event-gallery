import { expect, test, type Page } from "@playwright/test";
import { createEventViaForm, uniqueEventName } from "../helpers/admin-events";
import { fixture, tiles, wishCards } from "../helpers/guest";

/**
 * Wolne łącze: strona jest już widoczna, ale skrypty dopiero się wczytują.
 * `interact` działa na takiej stronie, potem skrypty dochodzą.
 */
async function beforeScripts(
  page: Page,
  url: string,
  interact: () => Promise<void>,
): Promise<void> {
  let release = () => {};
  const released = new Promise<void>((resolve) => (release = resolve));
  const scripts = /\/_next\/.*\.js/;
  await page.route(scripts, async (route) => {
    await released;
    await route.continue();
  });
  await page.goto(url, { waitUntil: "commit" });
  await interact();
  release();
}

test("imię i pliki wybrane przed wczytaniem skryptów nie giną", async ({
  page,
}, testInfo) => {
  const guestLink = await createEventViaForm(page, {
    name: uniqueEventName(testInfo, "Wolny start"),
  });
  await beforeScripts(page, guestLink, async () => {
    await page.getByLabel(/Jak masz na imię/).fill("Ania");
    await page
      .getByLabel("Dodaj zdjęcia i filmy")
      .setInputFiles(fixture("photo.jpg"));
  });

  await expect(page).toHaveURL(/\/upload$/, { timeout: 30_000 });
  await expect(page.getByText("Wysłano wszystko (1)")).toBeVisible({
    timeout: 30_000,
  });
  await page.goto(`${guestLink}/gallery`);
  await tiles(page).first().click();
  await expect(page.getByRole("dialog")).toContainText("Dodano przez: Ania");
});

test("życzenia pisane przed wczytaniem skryptów nie giną", async ({
  page,
}, testInfo) => {
  const guestLink = await createEventViaForm(page, {
    name: uniqueEventName(testInfo, "Wolna księga"),
  });
  const submit = page.getByRole("button", { name: "Dodaj wpis" });
  await beforeScripts(page, `${guestLink}/wishes/new`, async () => {
    await page.getByLabel("Podpis").fill("Ola");
    await page.getByLabel("Życzenia").fill("Sto lat!");
    await page
      .getByLabel("Dodaj zdjęcie lub film")
      .setInputFiles(fixture("photo.jpg"));
    // Wysłanie formularza przeglądarką przeładowałoby stronę i skasowało wpis.
    await expect(submit).toBeDisabled();
  });

  await expect(submit).toBeEnabled({ timeout: 30_000 });
  await expect(page.getByText("photo.jpg")).toBeVisible();
  await submit.click();
  await expect(page).toHaveURL(/\/wishes$/);
  const card = wishCards(page).first();
  await expect(card).toContainText("Ola", { timeout: 30_000 });
  await expect(card).toContainText("Sto lat!");
});
