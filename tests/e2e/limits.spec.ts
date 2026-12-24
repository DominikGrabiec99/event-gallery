import { type Page } from "@playwright/test";
import { expect, test } from "../helpers/test";
import {
  createPanelEvent,
  openLimits,
  saveSettings,
} from "../helpers/admin-events";
import {
  goToNewWish,
  openGuest,
  tiles,
  uploadAsGuest,
  uploadRow,
  wishCards,
} from "../helpers/guest";

const PHOTO_LIMIT = "Największe zdjęcie (MB)";

const setWishLimit = (page: Page, panel: string, value: string) =>
  saveSettings(page, panel, async () => {
    await openLimits(page, "Limity dodawania");
    await page.getByLabel("Najdłuższy wpis (znaki)").fill(value);
  });

/** Zdjęcie o zadanym rozmiarze (treść nieważna: miniatura się nie zrobi). */
const bigPhoto = (name: string, megabytes: number) => ({
  name,
  mimeType: "image/jpeg",
  buffer: Buffer.alloc(megabytes * 1024 * 1024, 1),
});

const setPhotoLimit = (page: Page, panel: string, value: string) =>
  saveSettings(page, panel, async () => {
    await openLimits(page, "Limity dodawania");
    await page.getByLabel(PHOTO_LIMIT).fill(value);
  });

const limitsResponse = (page: Page) =>
  page.waitForResponse((response) => response.url().endsWith("/limits"));

test("obniżenie i podniesienie limitu działa w otwartej karcie gościa", async ({
  page,
  browser,
}, testInfo) => {
  test.slow();
  const { guestLink, panel } = await createPanelEvent(page, testInfo, "Limit");
  const guest = await openGuest(browser, testInfo, guestLink);
  await guest.waitForLoadState("networkidle");
  await expect(guest.getByText(/zdjęcia do 30 MB/)).toBeVisible();

  await setPhotoLimit(page, panel, "1");

  // Karta ma jeszcze stary limit, więc odmawia serwer.
  await guest
    .getByLabel("Dodaj zdjęcia i filmy")
    .setInputFiles(bigPhoto("pierwsze.jpg", 2));
  await expect(uploadRow(guest, "pierwsze.jpg")).toContainText(
    "Plik jest za duży (maks. 1 MB).",
  );
  await expect(guest.getByText(/zdjęcia do 1 MB/)).toBeVisible();

  await setPhotoLimit(page, panel, "3");
  // Karta zna jeszcze 1 MB: przed odmową pobiera limity i plik przechodzi.
  const fresh = limitsResponse(guest);
  await guest
    .getByLabel("Dodaj więcej")
    .setInputFiles(bigPhoto("drugie.jpg", 2));
  await fresh;
  await expect(uploadRow(guest, "drugie.jpg")).toContainText("Wysłano", {
    timeout: 30_000,
  });
  await expect(guest.getByText(/zdjęcia do 3 MB/)).toBeVisible();

  await guest.context().close();
});

test("długość wpisu: nowy limit odrzuca bez obcinania treści", async ({
  page,
  browser,
}, testInfo) => {
  const { guestLink, panel } = await createPanelEvent(page, testInfo, "Wpis");
  const guest = await openGuest(browser, testInfo, `${guestLink}/wishes/new`);
  await guest.waitForLoadState("networkidle");
  const body = "Sto lat! ".repeat(20).trim();
  await guest.getByLabel("Podpis").fill("Ania");
  await guest.getByLabel("Życzenia").fill(body);
  await expect(guest.getByText(`${body.length} / 1000`)).toBeVisible();

  await setWishLimit(page, panel, "100");

  await guest.getByRole("button", { name: "Dodaj wpis" }).click();
  await expect(
    guest.getByText(
      `Wpis może mieć maksymalnie 100 znaków (teraz: ${body.length}).`,
    ),
  ).toBeVisible();
  await expect(guest.getByText(`${body.length} / 100`)).toBeVisible();
  await expect(guest.getByLabel("Życzenia")).toHaveValue(body);

  // Limit podniesiony po odmowie: już następna próba go używa.
  await setWishLimit(page, panel, "500");
  await guest.getByRole("button", { name: "Dodaj wpis" }).click();
  await expect(wishCards(guest)).toContainText("Sto lat!");

  await guest.context().close();
});

test("nieudane pobranie limitów nie przeładowuje strony i nic nie gubi", async ({
  page,
  browser,
}, testInfo) => {
  test.slow();
  const { guestLink, panel } = await createPanelEvent(page, testInfo, "Sieć");
  const guest = await openGuest(browser, testInfo, guestLink);
  await guest.waitForLoadState("networkidle");
  // Znacznik w oknie przetrwa tylko bez przeładowania dokumentu.
  await guest.evaluate(() => Object.assign(window, { sameDocument: true }));
  let failed = 0;
  await guest.route("**/api/e/*/limits", (route) => {
    failed++;
    return route.abort();
  });
  await setPhotoLimit(page, panel, "1");
  await setWishLimit(page, panel, "100");

  // Odmawia serwer, a pobranie nowych limitów pada.
  await guest.getByLabel("Dodaj zdjęcia i filmy").setInputFiles([
    bigPhoto("duze.jpg", 2),
    {
      name: "male.jpg",
      mimeType: "image/jpeg",
      buffer: Buffer.from("plik-testowy"),
    },
  ]);
  await expect(uploadRow(guest, "duze.jpg")).toContainText("maks. 1 MB");
  await expect(uploadRow(guest, "male.jpg")).toContainText("Wysłano");
  await expect.poll(() => failed).toBeGreaterThan(0);

  await goToNewWish(guest);
  const body = "Sto lat! ".repeat(20).trim();
  await guest.getByLabel("Podpis").fill("Ania");
  await guest.getByLabel("Życzenia").fill(body);
  await guest.getByRole("button", { name: "Dodaj wpis" }).click();
  await expect(guest.getByText(/maksymalnie 100 znaków/)).toBeVisible();

  // Druga postać awarii: odpowiedź 500 z HTML. Tym razem odmowa lokalna.
  await guest.unroute("**/api/e/*/limits");
  await guest.route("**/api/e/*/limits", (route) =>
    route.fulfill({
      status: 500,
      contentType: "text/html",
      body: "<h1>Błąd</h1>",
    }),
  );
  const broken = limitsResponse(guest);
  await guest
    .getByLabel("Dodaj zdjęcie lub film")
    .setInputFiles(bigPhoto("ogromne.jpg", 31));
  await broken;
  await expect(guest.getByText("maks. 30 MB")).toBeVisible();
  await expect(guest.getByLabel("Życzenia")).toHaveValue(body);

  // Kolejka nadal ma oba pliki.
  await guest.getByRole("link", { name: "Wróć" }).click();
  // Obie strony mają „Wróć” — czekamy na przejście, zanim klikniemy drugi raz.
  await expect(guest).toHaveURL(/\/wishes$/);
  await guest.getByRole("link", { name: "Wróć" }).click();
  await guest.getByRole("link", { name: /Wysłane pliki/ }).click();
  await expect(uploadRow(guest, "duze.jpg")).toBeVisible();
  await expect(uploadRow(guest, "male.jpg")).toBeVisible();
  expect(await guest.evaluate(() => "sameDocument" in window)).toBe(true);

  await guest.context().close();
});

test("otwarta galeria pobiera paczkami według nowych ustawień", async ({
  page,
  browser,
}, testInfo) => {
  test.skip(testInfo.project.name === "desktop", "paczki na telefonie");
  const { guestLink, panel } = await createPanelEvent(page, testInfo, "Paczki");
  await uploadAsGuest(page, guestLink, ["photo.jpg", "portrait.png"]);

  const context = await browser.newContext({ ...testInfo.project.use });
  await context.addInitScript(() => {
    Object.assign(navigator, {
      canShare: () => true,
      share: () => Promise.resolve(),
    });
  });
  const guest = await context.newPage();
  await guest.goto(`${guestLink}/gallery`);
  await expect(tiles(guest)).toHaveCount(2);

  await saveSettings(page, panel, async () => {
    await openLimits(page, "Limity pobierania");
    await page.getByLabel("Plików naraz na telefon").fill("1");
  });

  await guest.getByRole("button", { name: "Zaznacz" }).click();
  await guest.getByRole("button", { name: /Zaznacz wszystkie/ }).click();
  await guest.getByRole("button", { name: "Zapisz w telefonie" }).click();
  await expect(guest.getByRole("dialog")).toContainText("Paczka 1 z 2");

  await context.close();
});

test("ustawienia: błąd otwiera sekcję, przywracanie domyślnych i 360 px", async ({
  page,
}, testInfo) => {
  const { panel } = await createPanelEvent(page, testInfo, "Sekcje");
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto(`${panel}/settings`);
  await page.waitForLoadState("networkidle");
  const photo = page.getByLabel(PHOTO_LIMIT);
  const network = page.getByLabel("Pliki z jednej sieci na godzinę");
  const save = page.getByRole("button", { name: "Zapisz ustawienia" });
  await expect(photo).toBeHidden();

  // Wartość spoza zakresu w zwiniętej sekcji nie blokuje wysłania po cichu.
  await openLimits(page, "Limity dodawania");
  await photo.fill("1000");
  await openLimits(page, "Limity dodawania");
  await expect(photo).toBeHidden();
  await save.click();
  await expect(photo).toBeVisible();
  await expect(
    page.getByText("Podaj liczbę całkowitą od 1 do 100."),
  ).toBeVisible();

  await photo.fill("50");
  await network.fill("200");
  await expect(page.getByText(/mogą razem wyczerpać limit/)).toBeVisible();
  await save.click();
  await expect(
    page.getByText("Limit sieci nie może być niższy niż limit na gościa."),
  ).toBeVisible();

  await network.fill("4000");
  await save.click();
  await expect(page.getByText("Zapisano ustawienia.")).toBeVisible();

  // Po przeładowaniu sekcje są zwinięte, a wartości zapisane.
  await page.reload();
  await page.waitForLoadState("networkidle");
  await expect(photo).toBeHidden();
  await openLimits(page, "Limity dodawania");
  await openLimits(page, "Limity pobierania");
  await expect(photo).toHaveValue("50");

  await page.getByRole("button", { name: "Przywróć domyślne" }).first().click();
  await expect(photo).toHaveValue("30");
  await expect(network).toHaveValue("3000");
  await expect(page.getByText(/Wstawiono domyślne wartości/)).toBeVisible();
  await page.getByLabel("Plików naraz na telefon").fill("20");
  await expect(
    page.getByText("Starsze telefony mogą przerwać zapis."),
  ).toBeVisible();

  const overflow = await page.evaluate(
    () =>
      document.documentElement.scrollWidth -
      document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
  const summary = await page.locator("summary").first().boundingBox();
  expect(summary!.height).toBeGreaterThanOrEqual(44);

  await save.click();
  await expect(page.getByText("Zapisano ustawienia.")).toBeVisible();
  await expect(page.getByText(/Wstawiono domyślne wartości/)).toBeHidden();
  await page.reload();
  await page.waitForLoadState("networkidle");
  await openLimits(page, "Limity dodawania");
  await expect(photo).toHaveValue("30");
});
