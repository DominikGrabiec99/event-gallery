import {
  expect,
  test,
  type Browser,
  type Page,
  type TestInfo,
} from "@playwright/test";
import { createEventViaForm, uniqueEventName } from "../helpers/admin-events";
import {
  finishUpload,
  fixture,
  registerUpload,
  tiles,
  uploadAsGuest,
} from "../helpers/guest";

/** Tworzy wydarzenie i zwraca link gościa oraz adres panelu. */
async function createPanelEvent(page: Page, testInfo: TestInfo, base: string) {
  const name = uniqueEventName(testInfo, base);
  const guestLink = await createEventViaForm(page, { name });
  const panel = new URL(page.url()).pathname.replace(/\/share$/, "");
  return { name, guestLink, panel };
}

async function openGuest(browser: Browser, testInfo: TestInfo, url: string) {
  const context = await browser.newContext({ ...testInfo.project.use });
  const page = await context.newPage();
  await page.goto(url);
  return page;
}

async function openModeration(page: Page, panel: string, query = "") {
  await page.goto(`${panel}/moderation${query}`);
  await page.waitForLoadState("networkidle");
}

async function saveSettings(
  page: Page,
  panel: string,
  change: () => Promise<void>,
) {
  await page.goto(`${panel}/settings`);
  await page.waitForLoadState("networkidle");
  await change();
  await page.getByRole("button", { name: "Zapisz ustawienia" }).click();
  await expect(page.getByText("Zapisano ustawienia.")).toBeVisible();
}

/** Akcja moderacji na pierwszym pliku z listy. */
async function moderateFirst(page: Page, action: "Ukryj" | "Usuń") {
  await tiles(page).first().click();
  const viewer = page.getByRole("dialog");
  await viewer.getByRole("button", { name: action }).click();
  if (action === "Usuń") {
    await page.getByRole("button", { name: "Usuń 1 plik" }).click();
  }
}

async function moderateFirstApprove(page: Page) {
  await tiles(page).first().click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Zatwierdź" })
    .click();
}

const wishCards = (page: Page) => page.getByRole("article");

async function writeWish(page: Page, guestLink: string, body: string) {
  await page.goto(`${guestLink}/wishes/new`);
  await page.waitForLoadState("networkidle");
  await page.getByLabel("Podpis").fill("Ania");
  await page.getByLabel("Życzenia").fill(body);
  await page
    .getByLabel("Dodaj zdjęcie lub film")
    .setInputFiles(fixture("photo.jpg"));
  await page.getByRole("button", { name: "Dodaj wpis" }).click();
  await expect(page).toHaveURL(/\/wishes$/);
  await expect(page.getByRole("button", { name: "Pokaż zdjęcie" })).toBeVisible(
    { timeout: 30_000 },
  );
}

test("ukryty i usunięty plik znika u gościa bez przeładowania", async ({
  page,
  browser,
}, testInfo) => {
  test.slow();
  const { guestLink, panel } = await createPanelEvent(page, testInfo, "Ukryj");
  await uploadAsGuest(page, guestLink, ["photo.jpg", "portrait.png"], "Ania");

  const viewing = await openGuest(browser, testInfo, `${guestLink}/gallery`);
  const selecting = await openGuest(browser, testInfo, `${guestLink}/gallery`);
  await expect(tiles(viewing)).toHaveCount(2);
  await tiles(viewing).first().click();
  await expect(viewing.getByRole("dialog")).toContainText("1 / 2");
  const opened = viewing.url();
  await selecting.getByRole("button", { name: "Zaznacz" }).click();
  await selecting.getByRole("button", { name: /Zaznacz wszystkie/ }).click();
  await expect(selecting.getByText(/Zaznaczono 2/)).toBeVisible();

  await openModeration(page, panel);
  await expect(tiles(page)).toHaveCount(2);
  await moderateFirst(page, "Ukryj");
  await page.keyboard.press("Escape");
  await expect(tiles(page)).toHaveCount(1);

  // Podgląd przechodzi do sąsiada, a zaznaczenie traci ukryty plik.
  await expect(viewing.getByRole("dialog")).toContainText("1 / 1", {
    timeout: 25_000,
  });
  await expect(viewing.getByRole("dialog")).toContainText(
    "Ten plik nie jest już dostępny",
  );
  expect(viewing.url()).not.toBe(opened);
  await expect(selecting.getByText(/Zaznaczono 1/)).toBeVisible({
    timeout: 25_000,
  });

  // Usunięcie ostatniego widocznego zamyka podgląd i czyści adres.
  await moderateFirst(page, "Usuń");
  await expect(page.getByText(/Usunięto: 1 plik/)).toBeVisible();
  await expect(viewing.getByRole("dialog")).toBeHidden({ timeout: 25_000 });
  await expect(viewing).not.toHaveURL(/\?m=/);
  await expect(viewing.getByText("Nikt jeszcze nie dodał zdjęć")).toBeVisible();

  await viewing.context().close();
  await selecting.context().close();
});

test("akceptacja plików i wpisu z załącznikiem; edycja cofa do oczekujących", async ({
  page,
  browser,
}, testInfo) => {
  test.slow();
  const { guestLink, panel } = await createPanelEvent(page, testInfo, "Zgoda");
  await saveSettings(page, panel, () =>
    page.getByLabel("Pliki i wpisy wymagają mojej akceptacji").check(),
  );

  const author = await openGuest(browser, testInfo, guestLink);
  await expect(author.getByText(/po akceptacji organizatora/)).toBeVisible();
  await uploadAsGuest(author, guestLink, ["portrait.png"], "Ania");
  await writeWish(author, guestLink, "Sto lat!");
  await expect(
    wishCards(author).getByText("Czeka na akceptację organizatora"),
  ).toBeVisible();

  const other = await openGuest(browser, testInfo, `${guestLink}/gallery`);
  await expect(other.getByText("Nikt jeszcze nie dodał zdjęć")).toBeVisible();

  await page.goto(panel);
  await page
    .getByRole("link", { name: "Do akceptacji: 2", exact: true })
    .click();
  await page.waitForLoadState("networkidle");
  await moderateFirstApprove(page);
  await expect(page.getByText("Nic nie czeka na akceptację")).toBeVisible();
  await expect(tiles(other)).toHaveCount(1, { timeout: 25_000 });

  await openModeration(page, panel, "?type=wishes");
  await wishCards(page).getByRole("button", { name: "Zatwierdź" }).click();
  await expect(page.getByText("Nic nie czeka na akceptację")).toBeVisible();
  // Autor (ten sam ekran księgi) widzi zmianę bez przeładowania.
  await expect(
    wishCards(author).getByText("Czeka na akceptację organizatora"),
  ).toBeHidden({ timeout: 25_000 });

  await other.goto(`${guestLink}/wishes`);
  await expect(wishCards(other)).toContainText("Sto lat!");
  await expect(
    other.getByRole("button", { name: "Pokaż zdjęcie" }),
  ).toBeVisible();

  // Poprawka autora wymaga ponownej akceptacji.
  await wishCards(author).getByRole("button", { name: "Edytuj" }).click();
  await author.getByLabel("Treść wpisu").fill("Dwieście lat!");
  await author.getByRole("button", { name: "Zapisz" }).click();
  await expect(
    wishCards(author).getByText("Czeka na akceptację organizatora"),
  ).toBeVisible();
  await expect(other.getByText("Nikt jeszcze nie wpisał życzeń")).toBeVisible({
    timeout: 25_000,
  });

  await author.context().close();
  await other.context().close();
});

test("akcje zbiorcze: ukryj, pokaż, usuń z potwierdzeniem", async ({
  page,
}, testInfo) => {
  const { guestLink, panel } = await createPanelEvent(
    page,
    testInfo,
    "Zbiorcze",
  );
  await uploadAsGuest(page, guestLink, ["photo.jpg", "portrait.png"]);

  async function selectAll() {
    await page.getByRole("button", { name: "Zaznacz", exact: true }).click();
    await page.getByRole("button", { name: /Zaznacz wszystkie/ }).click();
  }

  await openModeration(page, panel);
  await selectAll();
  await page.getByRole("button", { name: "Ukryj" }).click();
  await expect(page.getByText("Ukryto: 2 pliki.")).toBeVisible();

  await page.getByRole("link", { name: "Ukryte (2)" }).click();
  await expect(tiles(page)).toHaveCount(2);
  await selectAll();
  await page.getByRole("button", { name: "Pokaż" }).click();
  await expect(page.getByText("Przywrócono: 2 pliki.")).toBeVisible();

  await page.getByRole("link", { name: "Widoczne (2)" }).click();
  await expect(tiles(page)).toHaveCount(2);
  await selectAll();
  await page.getByRole("button", { name: "Usuń" }).click();
  await expect(page.getByRole("alertdialog")).toContainText("Usunąć 2 pliki?");
  await page.getByRole("button", { name: "Usuń 2 pliki" }).click();
  await expect(page.getByText("Usunięto: 2 pliki.")).toBeVisible();
  await expect(page.getByRole("link", { name: "Widoczne (0)" })).toBeVisible();
});

test("ustawienia: nazwa bez zmiany linku, zamknięcie, księga i pobieranie", async ({
  page,
  request,
}, testInfo) => {
  const { name, guestLink, panel } = await createPanelEvent(
    page,
    testInfo,
    "Ustawienia",
  );
  await uploadAsGuest(page, guestLink, ["photo.jpg"]);
  // Plik zarejestrowany przed zamknięciem, wysłany po nim.
  const late = await registerUpload(
    request,
    guestLink.slice(-10),
    "5d3c1f0e-8b7a-4c6d-9e2f-1a2b3c4d5e6f",
    Buffer.from("plik-testowy"),
  );

  await saveSettings(page, panel, async () => {
    await page
      .getByLabel("Nazwa wyświetlana gościom")
      .fill(`${name} po zmianie`);
    await page.getByLabel(/Zamknij wysyłanie/).fill("2020-01-01T10:00");
    await expect(page.getByText(/Ta data już minęła/)).toBeVisible();
    await page.getByLabel("Goście mogą pobierać pliki").uncheck();
    await page.getByLabel("Limit długości filmu (sekundy)").fill("90");
  });

  // Formularz po zapisie pokazuje zapisane wartości.
  await expect(page.getByLabel("Goście mogą pobierać pliki")).not.toBeChecked();
  await expect(page.getByLabel("Księga gości włączona")).toBeChecked();
  await expect(page.getByLabel(/Zamknij wysyłanie/)).toHaveValue(
    "2020-01-01T10:00",
  );
  await expect(page.getByLabel("Limit długości filmu (sekundy)")).toHaveValue(
    "90",
  );
  await finishUpload(request, late);

  await page.goto(guestLink);
  await expect(
    page.getByRole("heading", { level: 1, name: `${name} po zmianie` }),
  ).toBeVisible();
  await expect(page.getByLabel("Dodaj zdjęcia i filmy")).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Księga gości" })).toBeVisible();
  await page.getByRole("link", { name: "Zobacz galerię" }).click();
  await expect(tiles(page)).toHaveCount(2);
  await expect(page.getByRole("button", { name: "Zaznacz" })).toHaveCount(0);

  await saveSettings(page, panel, () =>
    page.getByLabel("Księga gości włączona").uncheck(),
  );
  await page.goto(guestLink);
  await expect(
    page.getByRole("link", { name: "Zobacz galerię" }),
  ).toBeVisible();
  await expect(page.getByRole("link", { name: "Księga gości" })).toHaveCount(0);

  for (const path of [
    guestLink,
    `${guestLink}/gallery`,
    panel,
    `${panel}/settings`,
    `${panel}/moderation`,
    `${panel}/share`,
  ]) {
    const response = await page.request.get(path);
    expect(response.ok()).toBe(true);
    expect(await response.text()).not.toMatch(/passwordHash|password_hash/);
  }
});

test("telefon 360 px: bez poziomego przewijania, filtry w jednej linii", async ({
  page,
}, testInfo) => {
  const { guestLink, panel } = await createPanelEvent(page, testInfo, "Wąsko");
  await uploadAsGuest(page, guestLink, ["clip.mp4"]);
  await page.setViewportSize({ width: 360, height: 740 });

  for (const path of [panel, `${panel}/moderation`, `${panel}/settings`]) {
    await page.goto(path);
    await page.waitForLoadState("networkidle");
    expect(
      await page.evaluate(
        () =>
          document.documentElement.scrollWidth -
          document.documentElement.clientWidth,
      ),
    ).toBeLessThanOrEqual(0);
  }

  await openModeration(page, panel);
  const filters = page
    .getByRole("navigation", { name: "Status" })
    .getByRole("link");
  const boxes = await Promise.all(
    (await filters.all()).map((filter) => filter.boundingBox()),
  );
  expect(boxes).toHaveLength(3);
  expect(new Set(boxes.map((box) => box!.y)).size).toBe(1);
  expect(Math.min(...boxes.map((box) => box!.height))).toBeGreaterThanOrEqual(
    44,
  );
});

test("wpisywanie roku daty zamknięcia nie wywraca formularza", async ({
  page,
}, testInfo) => {
  const { panel } = await createPanelEvent(page, testInfo, "Rok");
  const errors: Error[] = [];
  page.on("pageerror", (error) => errors.push(error));
  await page.goto(`${panel}/settings`);
  await page.waitForLoadState("networkidle");

  const input = page.getByLabel(/Zamknij wysyłanie/);
  await input.fill("2028-06-17T21:00");
  // Segmenty pola: miesiąc, dzień, rok.
  await input.focus();
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  for (const digit of "2029") {
    await page.keyboard.press(digit);
    await expect(input).toBeVisible();
  }

  await expect(input).toHaveValue("2029-06-17T21:00");
  expect(errors).toEqual([]);
  await page.getByRole("button", { name: "Zapisz ustawienia" }).click();
  await expect(page.getByText("Zapisano ustawienia.")).toBeVisible();
  // Kolejna zmiana chowa potwierdzenie.
  await page.getByLabel("Księga gości włączona").uncheck();
  await expect(page.getByText("Zapisano ustawienia.")).toBeHidden();
});
