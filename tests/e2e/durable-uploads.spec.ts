import {
  test as base,
  type BrowserContext,
  type Page,
  type Route,
} from "@playwright/test";
import { expect } from "../helpers/test";
import {
  createPanelEvent,
  saveSettings,
  setEventPassword,
} from "../helpers/admin-events";
import { openStoringContext } from "../helpers/context";
import {
  beforeScripts,
  fillWish,
  fixture,
  tiles,
  uploadRow as row,
  wishCards,
} from "../helpers/guest";

const test = base.extend({
  context: async ({ browserName, browser }, provide, testInfo) => {
    const { context, close } = await openStoringContext(
      browserName,
      browser,
      testInfo.project.use,
    );
    await provide(context);
    await close();
  },
});

const SAVED = /pliki poczekają w tym telefonie/;
const notices = (page: Page) =>
  page.getByRole("status", { name: "Zaległe pliki" });
const isFilePut = (url: URL) => url.pathname.includes("/originals/");

/**
 * Wstrzymuje wysyłkę oryginałów (żądanie wisi) do `release()`. Liczy, ile
 * ich zaczęto.
 */
async function holdFiles(page: Page) {
  const held: Route[] = [];
  let holding = true;
  let started = 0;
  await page.route(isFilePut, async (route) => {
    if (route.request().method() !== "PUT") return route.continue();
    started++;
    if (holding) held.push(route);
    else await route.continue();
  });
  return {
    started: () => started,
    async release() {
      holding = false;
      // Żądania z przeładowanej strony już nie istnieją.
      await Promise.all(
        held.splice(0).map((route) => route.continue().catch(() => {})),
      );
    },
  };
}

const pick = (page: Page, ...files: string[]) =>
  page
    .getByLabel(/Wybierz zdjęcia i filmy|Dodaj więcej/)
    .setInputFiles(files.map(fixture));

/** Wybiera pliki i czeka: wysyłka wisi, a kopie są już w telefonie. */
async function pickHeld(page: Page, ...names: string[]) {
  const files = await holdFiles(page);
  await pick(page, ...names);
  await expect.poll(files.started).toBe(names.length);
  await expect(page.getByText(SAVED)).toBeVisible();
  return files;
}

/**
 * Gość dodaje zdjęcie bez sieci i zamyka kartę. Zwraca kartę organizatora,
 * który coś w tym czasie zmienia.
 */
async function leaveWaiting(page: Page, context: BrowserContext) {
  await context.setOffline(true);
  await pick(page, "photo.jpg");
  await expect(page.getByText(SAVED)).toBeVisible();
  await page.close();
  await context.setOffline(false);
  return context.newPage();
}

/** Organizator generuje nowy link; zwraca go. */
async function rotateLink(admin: Page, panel: string, oldLink: string) {
  await admin.goto(`${panel}/share`);
  await admin.waitForLoadState("networkidle");
  await admin.getByRole("button", { name: "Wygeneruj nowy link" }).click();
  await admin.getByRole("button", { name: "Tak, nowy link" }).click();
  await expect(admin.getByTestId("guest-link")).not.toHaveText(oldLink);
  return (await admin.getByTestId("guest-link").textContent())!.trim();
}

/** Zawartość magazynu w przeglądarce, bez śladów po usuniętych plikach. */
const stored = (page: Page) =>
  page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open("event-gallery");
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const read = (name: string) =>
      new Promise<{ removed?: boolean }[]>((resolve) => {
        if (!db.objectStoreNames.contains(name)) return resolve([]);
        const request = db.transaction(name).objectStore(name).getAll();
        request.onsuccess = () => resolve(request.result);
      });
    const result = {
      uploads: (await read("uploads")).filter((entry) => !entry.removed).length,
      files: (await read("files")).length,
    };
    db.close();
    return result;
  });

const EMPTY = { uploads: 0, files: 0 };

async function expectInGallery(page: Page, guestLink: string, count: number) {
  await page.goto(`${guestLink}/gallery`);
  await expect(tiles(page)).toHaveCount(count, { timeout: 30_000 });
}

const sentAll = (page: Page, count: number) =>
  expect(page.getByText(`Wysłano wszystko (${count})`)).toBeVisible({
    timeout: 30_000,
  });

/** Nowe wydarzenie i otwarty ekran wysyłania. */
async function openUpload(page: Page, name: string) {
  const event = await createPanelEvent(page, test.info(), name);
  await page.goto(`${event.guestLink}/upload`);
  await page.waitForLoadState("networkidle");
  return event;
}

test("przeładowanie w trakcie wysyłania: plik dociera raz", async ({
  page,
}) => {
  const { guestLink } = await openUpload(page, "Przeładowanie");
  const files = await pickHeld(page, "photo.jpg");

  await page.reload();
  await expect.poll(files.started, { timeout: 15_000 }).toBe(2);
  await expect(notices(page)).toContainText("Wznowiono wysyłanie 1 pliku.");
  await files.release();
  await sentAll(page, 1);
  await expect(notices(page)).toContainText("Wysłano 1 zaległy plik.");
  expect(await stored(page)).toEqual(EMPTY);
  await expectInGallery(page, guestLink, 1);
});

test("zgubiona odpowiedź potwierdzenia: po przeładowaniu bez drugiej wysyłki", async ({
  page,
}) => {
  const { guestLink } = await openUpload(page, "Potwierdzenie");
  let confirmed = false;
  await page.route(/\/complete$/, async (route) => {
    if (confirmed) return route.continue();
    // Serwer przyjmuje plik, ale odpowiedź nie dociera.
    await route.fetch();
    confirmed = true;
  });
  let puts = 0;
  page.on("request", (request) => {
    if (request.method() === "PUT") puts++;
  });
  await pick(page, "photo.jpg");
  await expect.poll(() => confirmed).toBe(true);
  await expect(page.getByText(SAVED)).toBeVisible();

  puts = 0;
  await page.reload();
  await sentAll(page, 1);
  expect(puts).toBe(0);
  await expectInGallery(page, guestLink, 1);
});

test("bez sieci i po nieudanym przejściu: wysyła się z galerii", async ({
  page,
  context,
}) => {
  const { guestLink } = await openUpload(page, "Zerwane łącze");
  await context.setOffline(true);
  await pick(page, "photo.jpg");
  await expect(row(page, "photo.jpg")).toContainText("Czeka na internet");
  await expect(page.getByText(SAVED)).toBeVisible();

  await page.goto(`${guestLink}/gallery`).catch(() => {});
  // Przed powrotem sieci: w WebKit nieudane przejście zostawia starą stronę,
  // która inaczej wysłałaby plik, zanim nowa zdąży go wznowić.
  const files = await holdFiles(page);
  await context.setOffline(false);
  await page.goto(`${guestLink}/gallery`);
  await expect(notices(page)).toContainText("Wznowiono wysyłanie 1 pliku.", {
    timeout: 15_000,
  });
  // Także próba starej strony, jeśli przeżyła.
  await expect.poll(files.started).toBeGreaterThan(0);
  await files.release();
  await expect(notices(page)).toContainText("Wysłano 1 zaległy plik.");
  await expectInGallery(page, guestLink, 1);
});

test("po zamknięciu karty nowa kończy wysyłanie", async ({ page, context }) => {
  const { guestLink } = await openUpload(page, "Zamknięta karta");
  await pickHeld(page, "photo.jpg", "portrait.png");
  await page.close();

  const next = await context.newPage();
  await next.goto(`${guestLink}/upload`);
  await sentAll(next, 2);
  expect(await stored(next)).toEqual(EMPTY);
  await expectInGallery(next, guestLink, 2);
});

test("druga karta przy żywej pierwszej nie wysyła, po zamknięciu przejmuje", async ({
  page,
  context,
}) => {
  test.slow();
  const { guestLink } = await openUpload(page, "Dwie karty");
  await pickHeld(page, "photo.jpg");

  const second = await context.newPage();
  let requests = 0;
  second.on("request", (request) => {
    if (request.method() !== "GET") requests++;
  });
  await second.goto(`${guestLink}/upload`);
  await expect(notices(second)).toContainText(
    "1 plik wysyła się w innej karcie.",
    { timeout: 15_000 },
  );
  expect(requests).toBe(0);

  await page.close();
  await sentAll(second, 1);
  await expectInGallery(second, guestLink, 1);
});

test("hasło włączone przed powrotem: ekran hasła bez pętli, potem wysyłka", async ({
  page,
  context,
}) => {
  const { guestLink, panel } = await openUpload(page, "Hasło i kolejka");
  await pickHeld(page, "photo.jpg");
  await page.close();

  const admin = await context.newPage();
  await admin.goto(`${panel}/settings`);
  await admin.waitForLoadState("networkidle");
  await setEventPassword(admin, "tajne-haslo");
  // Organizator i gość to różne telefony: bez ciasteczka dostępu.
  await context.clearCookies();

  const guest = await context.newPage();
  let loads = 0;
  guest.on("request", (request) => {
    const url = new URL(request.url());
    if (url.pathname.endsWith("/upload") && request.method() === "GET") loads++;
  });
  await guest.goto(`${guestLink}/upload`);
  await expect(guest.getByText(/Wybrane pliki czekają/)).toBeVisible({
    timeout: 15_000,
  });
  await guest.waitForLoadState("networkidle");
  expect(loads).toBe(1);

  await guest.getByLabel("Hasło", { exact: true }).fill("tajne-haslo");
  await guest.getByRole("button", { name: "Wejdź" }).click();
  await sentAll(guest, 1);
});

test("bez IndexedDB wysyłka działa i niczego nie obiecuje", async ({
  page,
}) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, "indexedDB", { value: undefined });
  });
  const { guestLink } = await openUpload(page, "Bez magazynu");
  const files = await holdFiles(page);
  await pick(page, "photo.jpg");
  await expect.poll(files.started).toBe(1);
  await expect(page.getByText(/1 plik nie poczeka w telefonie/)).toBeVisible();
  await expect(page.getByText(SAVED)).toHaveCount(0);
  await files.release();
  await sentAll(page, 1);
  await expectInGallery(page, guestLink, 1);
});

test("formularz wpisu i załącznik wracają po przeładowaniu; wpis jest jeden", async ({
  page,
}) => {
  const { guestLink } = await createPanelEvent(
    page,
    test.info(),
    "Szkic wpisu",
  );
  await page.goto(`${guestLink}/wishes/new`);
  await page.waitForLoadState("networkidle");
  await page.getByLabel("Podpis").fill("Ola");
  await page.getByLabel("Życzenia").fill("Sto lat!");
  await page
    .getByLabel("Dodaj zdjęcie lub film")
    .setInputFiles(fixture("photo.jpg"));
  await expect(page.getByText("photo.jpg")).toBeVisible();

  await page.reload();
  await expect(page.getByLabel("Życzenia")).toHaveValue("Sto lat!");
  await expect(page.getByText("photo.jpg")).toBeVisible();

  // Wpis powstaje w API, ale odpowiedź ginie.
  let created = false;
  await page.route(/\/wishes$/, async (route) => {
    if (route.request().method() !== "POST" || created) return route.continue();
    await route.fetch();
    created = true;
  });
  await page.waitForLoadState("networkidle");
  await page.getByRole("button", { name: "Dodaj wpis" }).click();
  await expect.poll(() => created).toBe(true);
  await page.reload();
  await expect(page.getByLabel("Życzenia")).toHaveValue("Sto lat!");
  await expect(page.getByText("photo.jpg")).toBeVisible();

  const files = await holdFiles(page);
  await page.waitForLoadState("networkidle");
  await page.getByRole("button", { name: "Dodaj wpis" }).click();
  await expect(page).toHaveURL(/\/wishes$/);
  await expect.poll(files.started).toBe(1);
  await expect(wishCards(page)).toContainText(["Sto lat!"]);

  await page.reload();
  await expect.poll(files.started, { timeout: 15_000 }).toBe(2);
  await expect(wishCards(page)).toContainText(["Sto lat!"]);
  await files.release();
  await expect(
    wishCards(page).getByRole("button", { name: "Pokaż zdjęcie" }),
  ).toBeVisible({ timeout: 30_000 });
  await expect(wishCards(page)).toHaveCount(1);

  // Wysłany formularz jest pusty.
  await page.goto(`${guestLink}/wishes/new`);
  await expect(page.getByLabel("Życzenia")).toHaveValue("");
  await expect(page.getByText("photo.jpg")).toHaveCount(0);
});

test("nowy wpis przed wczytaniem skryptów nie gubi zdjęcia poprzedniego", async ({
  page,
}) => {
  const { guestLink } = await createPanelEvent(page, test.info(), "Dwa wpisy");
  const newWish = `${guestLink}/wishes/new`;
  const submit = page.getByRole("button", { name: "Dodaj wpis" });
  const draft = () =>
    page.evaluate(() =>
      Object.entries(localStorage).find(([key]) =>
        key.startsWith("event-gallery:wish:"),
      ),
    );

  await page.goto(newWish);
  await page.waitForLoadState("networkidle");
  await fillWish(page, "Pierwszy wpis");
  await expect(page.getByText("photo.jpg")).toBeVisible();
  const saved = (await draft())!;
  const files = await holdFiles(page);
  await submit.click();
  await expect(page).toHaveURL(/\/wishes$/);
  await expect.poll(files.started).toBe(1);
  // Karta ubita, zanim formularz zdążył się wyczyścić.
  await page.evaluate(
    ([key, value]) => localStorage.setItem(key, value),
    saved,
  );

  await beforeScripts(page, newWish, () =>
    fillWish(page, "Drugi wpis", "portrait.png"),
  );
  await expect(page.getByText("portrait.png")).toBeVisible({ timeout: 15_000 });
  await expect(page.getByLabel("Życzenia")).toHaveValue("Drugi wpis");
  await expect(submit).toBeEnabled();
  await submit.click();
  await expect(page).toHaveURL(/\/wishes$/);
  await files.release();
  for (const body of ["Pierwszy wpis", "Drugi wpis"]) {
    await expect(
      wishCards(page)
        .filter({ hasText: body })
        .getByRole("button", { name: "Pokaż zdjęcie" }),
    ).toBeVisible({ timeout: 30_000 });
  }
  await expect(wishCards(page)).toHaveCount(2);
});

test("zamknięte dodawanie zatrzymuje pliki, a otwarcie je wysyła", async ({
  page,
  context,
}) => {
  const { guestLink, panel } = await openUpload(page, "Zamknięcie");
  const admin = await leaveWaiting(page, context);
  const setStatus = (status: string) =>
    saveSettings(admin, panel, () =>
      admin.getByRole("radio", { name: status }).click(),
    );
  await setStatus("Zakończone");

  const guest = await context.newPage();
  await guest.goto(`${guestLink}/upload`);
  await expect(notices(guest)).toContainText(
    "Dodawanie jest zamknięte. 1 plik czeka w tym telefonie.",
    { timeout: 15_000 },
  );
  await setStatus("Aktywne");
  await notices(guest)
    .getByRole("button", { name: "Sprawdź ponownie" })
    .click();
  await sentAll(guest, 1);
});

test("po zmianie linku pliki ruszają z nowego", async ({ page, context }) => {
  const { guestLink, panel } = await openUpload(page, "Nowy link");
  const admin = await leaveWaiting(page, context);
  const newLink = await rotateLink(admin, panel, guestLink);

  const guest = await context.newPage();
  await guest.goto(`${guestLink}/upload`);
  await expect(
    guest.getByText(
      "Jeśli dostaniesz nowy link albo kod QR, otwórz go, a wyślemy 1 plik.",
    ),
  ).toBeVisible();
  await guest.goto(`${newLink}/upload`);
  await sentAll(guest, 1);
  expect(await stored(guest)).toEqual(EMPTY);
});

test("usunięcie oczekujących plików nic nie zostawia", async ({ page }) => {
  const { guestLink } = await openUpload(page, "Usuwanie");
  await pickHeld(page, "photo.jpg", "portrait.png");

  await page.getByRole("button", { name: "Usuń oczekujące pliki" }).click();
  await page
    .getByRole("alertdialog")
    .getByRole("button", { name: "Usuń pliki" })
    .click();
  await expect(page.getByText("Nie wybrano jeszcze plików")).toBeVisible();
  await expect.poll(() => stored(page)).toEqual(EMPTY);

  await page.reload();
  await page.waitForLoadState("networkidle");
  await expect(page.getByText("Nie wybrano jeszcze plików")).toBeVisible();
  await expectInGallery(page, guestLink, 0);
});

test("stara karta wstrzymana po zmianie linku nie blokuje nowej", async ({
  page,
  context,
}) => {
  const { guestLink, panel } = await openUpload(page, "Stara karta");
  // Rejestracja w starej karcie czeka, aż organizator zmieni link.
  let release = () => {};
  const released = new Promise<void>((resolve) => (release = resolve));
  await page.route(/\/uploads$/, async (route) => {
    await released;
    await route.continue();
  });
  await pick(page, "photo.jpg");
  await expect(page.getByText(SAVED)).toBeVisible();

  const admin = await context.newPage();
  const newLink = await rotateLink(admin, panel, guestLink);
  release();
  await expect(notices(page)).toContainText(
    "Jeśli dostaniesz nowy link albo kod QR, otwórz go, a wyślemy 1 plik.",
  );

  const fresh = await context.newPage();
  await fresh.goto(`${newLink}/upload`);
  await sentAll(fresh, 1);
  await expect(row(page, "photo.jpg")).toHaveCount(0);
  await expectInGallery(fresh, newLink, 1);
});

test("usunięty po dotarciu pliku znika z serwera, także po braku sieci", async ({
  page,
}) => {
  const { guestLink } = await openUpload(page, "Usunięty w drodze");
  const isDelete = /\/media\/[^/?]+$/;
  // Plik dociera, ale potwierdzenie i usunięcie nie przechodzą.
  await page.route(/\/complete$/, (route) => route.abort());
  await page.route(isDelete, (route) => route.abort());
  const stored = page.waitForResponse(
    (response) =>
      response.request().method() === "PUT" &&
      isFilePut(new URL(response.url())),
  );
  await pick(page, "photo.jpg");
  await stored;
  const failed = page.waitForEvent(
    "requestfailed",
    (request) => request.method() === "DELETE",
  );
  await page.getByRole("button", { name: "Usuń photo.jpg z listy" }).click();
  await failed;
  await expect(row(page, "photo.jpg")).toHaveCount(0);

  await page.unroute(isDelete);
  const deleted = page.waitForResponse(
    (response) => response.request().method() === "DELETE",
  );
  await page.reload();
  expect((await deleted).status()).toBe(204);
  await page.goto(`${guestLink}/gallery`);
  await expect(tiles(page)).toHaveCount(0);
});
