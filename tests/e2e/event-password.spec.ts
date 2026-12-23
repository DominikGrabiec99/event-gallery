import { expect, test, type Locator, type Page } from "@playwright/test";
import { createPanelEvent } from "../helpers/admin-events";
import {
  fixture,
  openGuest,
  tiles,
  uploadAsGuest,
  uploadRow,
  wishCards,
  writeWish,
} from "../helpers/guest";

const PASSWORD = "Żółty-słoń 7";
const NEXT_PASSWORD = "nowe-haslo-2";
const GUEST_PAGES = ["", "/upload", "/gallery", "/wishes", "/wishes/new"];

async function openSettings(page: Page, panel: string) {
  await page.goto(`${panel}/settings`);
  await page.waitForLoadState("networkidle");
}

async function setPassword(page: Page, panel: string, password: string) {
  await openSettings(page, panel);
  await page.getByLabel(/Hasło dla gości|Nowe hasło/).fill(password);
  await page.getByRole("button", { name: /Ustaw hasło|Zmień hasło/ }).click();
  await expect(page.getByText("Zapisano hasło.")).toBeVisible();
}

const passwordField = (page: Page) => page.getByLabel("Hasło", { exact: true });
const enterButton = (page: Page) =>
  page.getByRole("button", { name: /Wejdź|Spróbuj ponownie/ });

async function enterPassword(page: Page, password: string) {
  await page.waitForLoadState("networkidle");
  await passwordField(page).fill(password);
  await enterButton(page).click();
}

/**
 * Gość dodaje zdjęcie, a jego rejestracja w API czeka na `release()` — tak,
 * żeby hasło włączyć, gdy plik jest jeszcze w kolejce.
 */
async function startHeldUpload(guest: Page) {
  let release = () => {};
  const released = new Promise<void>((resolve) => (release = resolve));
  let registrations = 0;
  await guest.route(/\/uploads$/, async (route) => {
    registrations++;
    await released;
    await route.continue();
  });
  await guest
    .getByLabel("Dodaj zdjęcia i filmy")
    .setInputFiles(fixture("photo.jpg"));
  await expect(guest).toHaveURL(/\/upload$/);
  return { release, registrations: () => registrations };
}

test("hasło: blokada wszystkich stron i API, wejście, zmiana i usunięcie", async ({
  page,
  browser,
  playwright,
  baseURL,
}, testInfo) => {
  test.slow();
  const { name, guestLink, panel } = await createPanelEvent(
    page,
    testInfo,
    "Sekret",
  );
  const token = guestLink.slice(-10);
  const author = await openGuest(browser, testInfo, guestLink);
  await uploadAsGuest(author, guestLink, ["photo.jpg"], "Zbyszek");
  await writeWish(author, guestLink, "Tajne życzenia");

  await openSettings(page, panel);
  await expect(page.getByText(/Wyłączone: wystarczy link/)).toBeVisible();
  const field = page.getByLabel(/Hasło dla gości/);
  await expect(field).toHaveAttribute("autocomplete", "new-password");
  await field.fill("abc");
  await page.getByRole("button", { name: "Ustaw hasło" }).click();
  await expect(page.getByText(/co najmniej 6 znaków\./)).toBeVisible();
  const toggle = page.getByRole("button", { name: "Pokaż hasło" });
  await expect(toggle).toHaveAttribute("aria-pressed", "false");
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-pressed", "true");
  await expect(field).toHaveAttribute("type", "text");
  await setPassword(page, panel, `  ${PASSWORD}  `);
  await expect(page.getByText(/Włączone: goście muszą/)).toBeVisible();

  await page.goto(`${panel}/share`);
  await expect(
    page.getByText("Wydarzenie ma hasło, przekaż je gościom."),
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Ustawienia hasła" }),
  ).toBeVisible();
  await page.goto(`${panel}/print`);
  await expect(
    page.getByText("Potrzebne będzie hasło od organizatora."),
  ).toBeVisible();

  // HTML i RSC bez ciasteczka: żadnych danych galerii ani skrótu hasła.
  const stranger = await playwright.request.newContext({ baseURL });
  for (const path of GUEST_PAGES) {
    const variants: Record<string, string>[] = [{}, { rsc: "1" }];
    for (const headers of variants) {
      const response = await stranger.get(`${guestLink}${path}`, { headers });
      const body = await response.text();
      // RSC niesie tylko propsy ekranu hasła; jego tekst widać w HTML.
      expect(body, path).toContain(
        "rsc" in headers ? "PasswordGate" : "chronione hasłem",
      );
      expect(body, path).not.toMatch(
        /pbkdf2|passwordHash|password_hash|dev-storage|Zbyszek|Tajne życzenia/,
      );
    }
  }
  const api = await stranger.get(`/api/e/${token}/media`);
  expect(api.status()).toBe(401);
  expect(await api.json()).toMatchObject({
    error: { code: "PASSWORD_REQUIRED" },
  });
  await stranger.dispose();

  const guest = await openGuest(browser, testInfo, guestLink);
  for (const path of GUEST_PAGES) {
    await guest.goto(`${guestLink}${path}`);
    await expect(guest.getByRole("heading", { level: 1, name })).toBeVisible();
    await expect(passwordField(guest)).toBeVisible();
    expect((await enterButton(guest).boundingBox())!.height).toBe(56);
  }

  await guest.goto(`${guestLink}/gallery`);
  await enterPassword(guest, "zle-haslo");
  await expect(guest.getByRole("alert").filter({ hasText: /./ })).toHaveText(
    "Nieprawidłowe hasło.",
  );
  await expect(passwordField(guest)).toHaveAttribute("aria-invalid", "true");

  // Brak sieci: komunikat i ponowienie tym samym przyciskiem.
  await guest.route("**/access", (route) => route.abort());
  await enterPassword(guest, PASSWORD);
  await expect(guest.getByText("Brak połączenia z internetem.")).toBeVisible();
  await guest.unroute("**/access");
  await guest.route("**/access", (route) =>
    route.fulfill({
      status: 429,
      json: { error: { code: "RATE_LIMITED", message: "Za dużo prób." } },
    }),
  );
  await guest.getByRole("button", { name: "Spróbuj ponownie" }).click();
  await expect(guest.getByText("Za dużo prób.")).toBeVisible();
  await guest.unroute("**/access");

  await enterPassword(guest, PASSWORD);
  await expect(tiles(guest)).toHaveCount(1);
  await expect(guest).toHaveURL(/\/gallery$/);
  const [cookie] = await guest.context().cookies();
  expect(cookie).toMatchObject({
    httpOnly: true,
    sameSite: "Lax",
    path: "/",
    secure: false,
  });

  // Po wejściu działa wysyłanie, księga i adres z podglądem.
  await uploadAsGuest(guest, guestLink, ["portrait.png"]);
  await guest.goto(`${guestLink}/wishes`);
  await expect(wishCards(guest)).toContainText("Tajne życzenia");
  await writeWish(guest, guestLink, "Od drugiego gościa");
  await guest.goto(`${guestLink}/gallery`);
  await expect(tiles(guest)).toHaveCount(2);
  await tiles(guest).first().click();
  await expect(guest).toHaveURL(/\?m=/);
  const viewed = guest.url();

  await setPassword(page, panel, NEXT_PASSWORD);
  await guest.reload();
  await enterPassword(guest, PASSWORD);
  await expect(guest.getByText("Nieprawidłowe hasło.")).toBeVisible();
  await enterPassword(guest, NEXT_PASSWORD);
  await expect(guest.getByRole("dialog")).toBeVisible();
  expect(guest.url()).toBe(viewed);

  await openSettings(page, panel);
  await page.getByRole("button", { name: "Usuń hasło" }).click();
  await page.getByRole("button", { name: "Tak, usuń hasło" }).click();
  await expect(page.getByText("Usunięto hasło.")).toBeVisible();
  await expect(page.getByText(/Wyłączone: wystarczy link/)).toBeVisible();
  const newcomer = await openGuest(browser, testInfo, `${guestLink}/gallery`);
  await expect(tiles(newcomer)).toHaveCount(2);

  for (const context of [author, guest, newcomer]) {
    await context.context().close();
  }
});

test("hasło włączone przy otwartej galerii i księdze pokazuje ekran hasła", async ({
  page,
  browser,
}, testInfo) => {
  test.slow();
  const { guestLink, panel } = await createPanelEvent(page, testInfo, "Nagle");
  const gallery = await openGuest(browser, testInfo, `${guestLink}/gallery`);
  const wishes = await openGuest(browser, testInfo, `${guestLink}/wishes`);
  const writing = await openGuest(browser, testInfo, `${guestLink}/wishes/new`);
  await writing.waitForLoadState("networkidle");
  await writing.getByLabel("Podpis").fill("Ola");
  await writing.getByLabel("Życzenia").fill("Długo pisany tekst");

  await setPassword(page, panel, PASSWORD);
  await expect(passwordField(gallery)).toBeVisible({ timeout: 25_000 });
  await expect(passwordField(wishes)).toBeVisible({ timeout: 25_000 });

  // Wpis pisany w chwili włączenia hasła nie przepada.
  await writing.getByRole("button", { name: "Dodaj wpis" }).click();
  await enterPassword(writing, PASSWORD);
  await expect(writing.getByLabel("Życzenia")).toHaveValue(
    "Długo pisany tekst",
  );

  for (const context of [gallery, wishes, writing]) {
    await context.context().close();
  }
});

test("plik w kolejce przy włączeniu hasła wysyła się po jego podaniu", async ({
  page,
  browser,
}, testInfo) => {
  test.slow();
  const { guestLink, panel } = await createPanelEvent(page, testInfo, "Kolej");
  const guest = await openGuest(browser, testInfo, guestLink);
  await guest.waitForLoadState("networkidle");

  const held = await startHeldUpload(guest);
  await expect(uploadRow(guest, "photo.jpg")).toBeVisible();
  await setPassword(page, panel, PASSWORD);
  held.release();

  await expect(passwordField(guest)).toBeVisible();
  await expect(guest.getByText(/Wybrane pliki czekają/)).toBeVisible();
  // Bez pętli: po 401 nie ma kolejnych prób.
  await guest.waitForTimeout(3_000);
  expect(held.registrations()).toBe(1);

  await enterPassword(guest, PASSWORD);
  await expect(guest.getByText("Wysłano wszystko (1)")).toBeVisible({
    timeout: 30_000,
  });
  expect(held.registrations()).toBe(2);
  await expect(guest).toHaveURL(/\/upload$/);
  await guest.context().close();
});

test("przed wczytaniem JS hasło nie trafia do adresu", async ({
  page,
  browser,
}, testInfo) => {
  const { guestLink, panel } = await createPanelEvent(page, testInfo, "BezJS");
  await setPassword(page, panel, PASSWORD);
  const sent: string[] = [];
  const watch = (watched: Page) =>
    watched.on("request", (request) =>
      sent.push(decodeURIComponent(request.url()) + (request.postData() ?? "")),
    );

  async function trySubmit(watched: Page, field: Locator, button: Locator) {
    const url = watched.url();
    await field.fill("sekret-przed-js");
    await field.press("Enter");
    await button.click({ force: true });
    await watched.waitForTimeout(1_000);
    expect(watched.url()).toBe(url);
  }

  // Gość: JavaScript wyłączony.
  const context = await browser.newContext({
    ...testInfo.project.use,
    javaScriptEnabled: false,
  });
  const guest = await context.newPage();
  watch(guest);
  await guest.goto(guestLink);
  const loading = guest.getByRole("button", { name: "Wczytywanie…" });
  await expect(loading).toBeDisabled();
  await expect(guest.getByText(/Włącz obsługę JavaScriptu/)).toBeVisible();
  await trySubmit(guest, passwordField(guest), loading);
  await context.close();

  // Panel: strona widoczna, ale skrypty aplikacji jeszcze się nie wczytały.
  await page.route(/\/_next\/.*\.js/, (route) => route.abort());
  watch(page);
  await page.goto(`${panel}/settings`);
  await trySubmit(
    page,
    page.getByLabel(/Nowe hasło/),
    page.getByRole("button", { name: "Zmień hasło" }),
  );

  expect(sent.join("\n")).not.toContain("sekret-przed-js");
});

test("tło: 401 z wysyłki nie kasuje pisanego wpisu z załącznikiem", async ({
  page,
  browser,
}, testInfo) => {
  test.slow();
  const { guestLink, panel } = await createPanelEvent(page, testInfo, "Tlo");
  const guest = await openGuest(browser, testInfo, guestLink);
  await guest.waitForLoadState("networkidle");

  const held = await startHeldUpload(guest);
  // Przejścia w aplikacji, żeby kolejka wysyłek została w pamięci.
  await guest.getByRole("link", { name: "Wróć" }).click();
  await guest.getByRole("link", { name: "Księga gości" }).click();
  await guest.getByRole("link", { name: "Wpisz życzenia" }).click();
  await guest.getByLabel("Podpis").fill("Ola");
  await guest.getByLabel("Życzenia").fill("Pisane w trakcie wysyłki");
  await guest
    .getByLabel("Dodaj zdjęcie lub film")
    .setInputFiles(fixture("portrait.png"));

  await setPassword(page, panel, PASSWORD);
  held.release();
  await enterPassword(guest, PASSWORD);

  await expect(guest.getByLabel("Życzenia")).toHaveValue(
    "Pisane w trakcie wysyłki",
  );
  await expect(guest.getByText("portrait.png")).toBeVisible();
  // Po wysłaniu szkic znika.
  await guest.getByRole("button", { name: "Dodaj wpis" }).click();
  await expect(guest).toHaveURL(/\/wishes$/);
  await guest.getByRole("link", { name: "Wpisz życzenia" }).click();
  await expect(guest.getByLabel("Życzenia")).toHaveValue("");
  await guest.context().close();
});
