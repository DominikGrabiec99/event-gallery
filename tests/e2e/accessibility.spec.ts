import { readFile } from "node:fs/promises";
import { type Page } from "@playwright/test";
import { expect, test } from "../helpers/test";
import { expectAccessible } from "../helpers/a11y";
import {
  createPanelEvent,
  openLimits,
  saveSettings,
  setEventPassword,
} from "../helpers/admin-events";
import { onlyOn } from "../helpers/download";
import {
  addWish,
  expectNoSideScroll,
  fillWish,
  finishUpload,
  fixture,
  registerUpload,
  tiles,
  wishCards,
  writeWish,
} from "../helpers/guest";

// Jeden profil wystarczy: te same ekrany i te same reguły.
test.use({ viewport: { width: 360, height: 740 } });
test.beforeEach(async ({ page }, testInfo) => {
  onlyOn(testInfo, "pixel");
  test.slow();
  // Bez animacji skan nie trafia na półprzezroczyste okno.
  await page.emulateMedia({ reducedMotion: "reduce" });
});

/** Wejście i czekanie na nagłówek strony (także po przekierowaniu). */
async function visit(page: Page, url: string) {
  await page.goto(url);
  await page.waitForLoadState("networkidle");
  await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
}

async function scan(page: Page, url: string) {
  await visit(page, url);
  await expectAccessible(page, url);
}

async function dialogScan(page: Page, screen: string) {
  await expect(page.locator("[role$=dialog]").last()).toBeVisible();
  await expectAccessible(page, screen);
  await page.keyboard.press("Escape");
}

/** Zdjęcie przez API; bez `finish` zostaje do akceptacji albo niedokończone. */
async function addPhoto(page: Page, token: string) {
  const bytes = await readFile(fixture("photo.jpg"));
  await finishUpload(
    page.request,
    await registerUpload(page.request, token, crypto.randomUUID(), bytes),
  );
}

test("ekrany gościa i okna", async ({ page }, testInfo) => {
  const { guestLink, panel } = await createPanelEvent(
    page,
    testInfo,
    "Dostępność gościa",
  );
  const token = guestLink.slice(-10);

  await scan(page, "/");
  await scan(page, `${guestLink}x`);
  await scan(page, `${guestLink}/gallery`);
  await scan(page, `${guestLink}/wishes`);
  await scan(page, `${guestLink}/upload`);
  await scan(page, `${guestLink}/privacy`);
  await scan(page, `${guestLink}/wishes/${crypto.randomUUID()}`);

  await visit(page, `${guestLink}/wishes/new`);
  await page.getByRole("button", { name: "Dodaj wpis" }).click();
  await expect(page.getByLabel("Podpis")).toBeFocused();
  await expectAccessible(page, "nowy wpis z błędami");
  await page.getByLabel("Podpis").fill("Ania");
  await page.getByRole("button", { name: "Dodaj wpis" }).click();
  await expect(page.getByLabel("Życzenia")).toBeFocused();

  await scan(page, guestLink);
  await page
    .getByLabel("Dodaj zdjęcia i filmy")
    .setInputFiles([fixture("photo.jpg"), fixture("too-long.mp4")]);
  await expect(page.getByText("Wysłano wszystko (1)")).toBeVisible({
    timeout: 30_000,
  });
  await expectAccessible(page, "wysyłanie z plikami");
  await expectNoSideScroll(page);

  await writeWish(page, guestLink, "Sto lat");
  await expectAccessible(page, "księga z własnym wpisem");
  await wishCards(page).getByRole("button", { name: "Edytuj" }).click();
  await dialogScan(page, "edycja wpisu");
  await wishCards(page).getByRole("button", { name: "Usuń" }).click();
  await dialogScan(page, "usunięcie wpisu");
  await wishCards(page).getByRole("button", { name: "Pokaż zdjęcie" }).click();
  await dialogScan(page, "załącznik wpisu");

  await visit(page, `${guestLink}/gallery`);
  await expect(tiles(page)).toHaveCount(1);
  await expectAccessible(page, "galeria");
  await tiles(page).first().click();
  const viewer = page.getByRole("dialog");
  await expectAccessible(page, "podgląd pliku");
  await viewer.getByRole("button", { name: "Usuń" }).click();
  await expectAccessible(page, "potwierdzenie usunięcia pliku");
  await page.getByRole("button", { name: "Anuluj" }).click();
  await viewer.getByRole("button", { name: "Zamknij podgląd" }).click();
  await page.getByRole("button", { name: "Zaznacz", exact: true }).click();
  await tiles(page).first().click();
  await expectAccessible(page, "zaznaczanie");
  await page
    .getByRole("button", { name: /Zapisz w telefonie|Pobierz pliki/ })
    .click();
  await dialogScan(page, "pobieranie");

  await page.route(/\/api\/e\/.*\/media/, (route) => route.abort());
  await page.getByRole("tab", { name: "Filmy" }).click();
  await expect(page.getByText("Nie udało się wczytać galerii")).toBeVisible();
  await expectAccessible(page, "błąd galerii");
  await page.unrouteAll({ behavior: "ignoreErrors" });

  await saveSettings(page, panel, async () => {
    await page.getByRole("radio", { name: "Zakończone" }).click();
  });
  await scan(page, guestLink);
  await scan(page, `${guestLink}/upload`);
  await scan(page, `${guestLink}/wishes/new`);

  await saveSettings(page, panel, async () => {});
  await setEventPassword(page, "sekret-123");
  await page.context().clearCookies();
  await visit(page, `${guestLink}/gallery`);
  await page.getByRole("button", { name: "Wejdź" }).click();
  await expectAccessible(page, "ekran hasła z błędem");
  await scan(page, `${guestLink}/privacy`);
  expect((await page.request.get(`/api/e/${token}/media`)).status()).toBe(401);
});

test("wpis z kodu QR i niewysłane pliki", async ({ page }, testInfo) => {
  page.on("dialog", (dialog) => void dialog.accept().catch(() => {}));
  const { guestLink } = await createPanelEvent(
    page,
    testInfo,
    "Dostępność w drodze",
  );
  const bytes = await readFile(fixture("photo.jpg"));
  const wishId = await addWish(page.request, guestLink.slice(-10), {
    body: "Sto lat",
    file: { bytes },
  });
  await visit(page, `${guestLink}/wishes/${wishId}`);
  await expect(page.getByText("Sto lat")).toBeVisible();
  await expectAccessible(page, "wpis z kodu QR");

  // Wysyłka wisi, więc pliki czekają.
  await page.route(/\/originals\//, () => {});
  await visit(page, `${guestLink}/upload`);
  await page
    .getByLabel(/Wybierz zdjęcia i filmy/)
    .setInputFiles(fixture("photo.jpg"));
  await page.getByRole("button", { name: "Usuń oczekujące pliki" }).click();
  await dialogScan(page, "usunięcie oczekujących plików");

  await visit(page, `${guestLink}/wishes/new`);
  await fillWish(page, "W drodze");
  await page.getByRole("button", { name: "Dodaj wpis" }).click();
  await expect(page).toHaveURL(/\/wishes$/);
  await expect(
    page.getByRole("article").filter({ hasText: "Twój wpis" }),
  ).toContainText("W drodze");
  await expectAccessible(page, "wpis w trakcie wysyłania");
});

test("ekrany panelu i okna", async ({ page }, testInfo) => {
  const { guestLink, panel } = await createPanelEvent(
    page,
    testInfo,
    "Dostępność panelu",
  );
  const token = guestLink.slice(-10);

  await scan(page, `${panel}`);
  await scan(page, `${panel}/moderation`);
  await scan(page, `${panel}/export`);
  await scan(page, `${panel}/guestbook/print`);

  await addPhoto(page, token);
  await addWish(page.request, token, { body: "Sto lat", guestName: "Ola" });
  // Niedokończone: karta sprzątania i informacje o brakach w eksporcie.
  await registerUpload(
    page.request,
    token,
    crypto.randomUUID(),
    await readFile(fixture("photo.jpg")),
  );

  await scan(page, "/admin");
  await scan(page, "/admin?page=999");
  await scan(page, panel);
  await visit(page, "/admin/events/new");
  await page.getByRole("button", { name: "Utwórz i aktywuj" }).click();
  await expect(page.getByText(/co najmniej 2 znaki/)).toBeVisible();
  await expectAccessible(page, "nowe wydarzenie z błędem");

  await scan(page, `${panel}/moderation?type=media&status=visible`);
  await tiles(page).first().click();
  await expectAccessible(page, "podgląd w moderacji");
  await page.getByRole("dialog").getByRole("button", { name: "Usuń" }).click();
  await expectAccessible(page, "usunięcie w moderacji");
  await page.getByRole("button", { name: "Anuluj" }).click();
  await expect(page.getByRole("alertdialog")).toBeHidden();
  await page.getByRole("button", { name: "Zamknij podgląd" }).click();
  await page.getByRole("button", { name: "Zaznacz", exact: true }).click();
  await tiles(page).first().click();
  await expectAccessible(page, "zaznaczanie w moderacji");
  await scan(page, `${panel}/moderation?type=wishes&status=visible`);
  await scan(page, `${panel}/moderation?type=wishes&status=hidden`);

  await scan(page, `${panel}/share`);
  await page.getByRole("button", { name: "Wygeneruj nowy link" }).click();
  await dialogScan(page, "nowy link");
  await scan(page, `${panel}/print`);

  await visit(page, `${panel}/settings`);
  await openLimits(page, "Limity dodawania");
  await openLimits(page, "Limity pobierania");
  await page.getByLabel("Plików naraz na telefon").fill("0");
  await page.getByRole("button", { name: "Zapisz ustawienia" }).click();
  await expect(page.getByText(/Popraw zaznaczone pola/)).toBeVisible();
  await expectAccessible(page, "ustawienia z błędem i limitami");
  await page.getByLabel(/Hasło dla gości/).fill("sekret-123");
  await page.getByRole("button", { name: "Ustaw hasło" }).click();
  await page.getByRole("button", { name: "Usuń hasło" }).click();
  await dialogScan(page, "usunięcie hasła");

  await scan(page, `${panel}/export`);
  await expect(page.getByText(/Paczki nie obejmują/)).toBeVisible();
  await scan(page, `${panel}/guestbook/print`);
  await visit(page, `${panel}/delete`);
  await expect(
    page.getByRole("status", { name: "Stan eksportu" }),
  ).toBeVisible();
  await expectAccessible(page, "usuwanie wydarzenia");
});

/** Czy element z fokusem ma obwódkę (na sobie, etykiecie albo nakładce). */
async function focusOutline(page: Page) {
  return page.evaluate(() => {
    const element = document.activeElement!;
    const styles = [
      getComputedStyle(element),
      getComputedStyle(element, "::after"),
      element.matches(".peer")
        ? getComputedStyle(element.nextElementSibling!)
        : null,
    ];
    return styles.some(
      (style) =>
        style &&
        (style.outlineStyle === "solid" || style.borderTopWidth === "3px"),
    );
  });
}

test("klawiatura, tekst 200% i ograniczony ruch", async ({
  page,
}, testInfo) => {
  const { guestLink, panel } = await createPanelEvent(
    page,
    testInfo,
    "Bardzo długa nazwa wydarzenia Konstantynopolitańczykowianeczka",
  );
  const token = guestLink.slice(-10);
  await addPhoto(page, token);
  await addPhoto(page, token);
  await addWish(page.request, token, { body: "Sto lat" });

  // Klawiatura: kafelek → podgląd → strzałki → Escape wraca na kafelek.
  await visit(page, `${guestLink}/gallery`);
  await expect(tiles(page)).toHaveCount(2);
  for (let step = 0; step < 12; step++) {
    await page.keyboard.press("Tab");
    expect(await focusOutline(page), `Tab ${step}`).toBe(true);
    if (
      await tiles(page)
        .first()
        .evaluate((e) => e === document.activeElement)
    )
      break;
  }
  await expect(tiles(page).first()).toBeFocused();
  await page.keyboard.press("Enter");
  const viewer = page.getByRole("dialog");
  await expect(viewer).toContainText("1 / 2");
  await page.keyboard.press("Tab");
  expect(await focusOutline(page)).toBe(true);
  await viewer.getByRole("button", { name: "Następne" }).focus();
  await page.keyboard.press("Enter");
  await expect(viewer).toContainText("2 / 2");
  // Przycisk się wyłączył, a strzałki nadal działają.
  await page.keyboard.press("ArrowLeft");
  await expect(viewer).toContainText("1 / 2");
  await page.keyboard.press("Escape");
  await expect(viewer).toBeHidden();
  await expect(tiles(page).first()).toBeFocused();

  // Wybór pliku z klawiatury: obwódkę dostaje etykieta.
  await visit(page, guestLink);
  await page.getByLabel("Dodaj zdjęcia i filmy").focus();
  await page.keyboard.press("Shift+Tab");
  await page.keyboard.press("Tab");
  expect(await focusOutline(page)).toBe(true);

  // Ograniczony ruch: okna bez animacji.
  await visit(page, `${guestLink}/gallery`);
  await tiles(page).first().click();
  const seconds = await viewer.evaluate((element) =>
    parseFloat(getComputedStyle(element).animationDuration),
  );
  expect(seconds).toBeLessThan(0.001);

  // Tekst 200% (jak większa czcionka w przeglądarce): bez przewijania w bok.
  await page.addInitScript(() => {
    document.addEventListener("DOMContentLoaded", () => {
      document.documentElement.style.fontSize = "200%";
    });
  });
  const screens = [
    guestLink,
    `${guestLink}/upload`,
    `${guestLink}/gallery`,
    `${guestLink}/wishes`,
    `${guestLink}/wishes/new`,
    `${guestLink}/privacy`,
    "/admin",
    panel,
    `${panel}/moderation`,
    `${panel}/share`,
    `${panel}/settings`,
    `${panel}/export`,
    `${panel}/delete`,
  ];
  for (const url of screens) {
    await visit(page, url);
    await expectNoSideScroll(page);
  }
  // Okno wyższe niż ekran da się przewinąć do przycisków.
  await visit(page, `${panel}/share`);
  await page.getByRole("button", { name: "Wygeneruj nowy link" }).click();
  await page.getByRole("button", { name: "Anuluj" }).click();
  await expect(page.getByRole("alertdialog")).toBeHidden();
});
