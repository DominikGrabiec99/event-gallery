import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  test as base,
  expect,
  webkit,
  type BrowserContext,
  type Page,
  type Route,
} from "@playwright/test";
import { createPanelEvent, saveSettings } from "../helpers/admin-events";
import { fixture, tiles, uploadRow as row, wishCards } from "../helpers/guest";

/**
 * WebKit w zwykłym (ulotnym) kontekście nie zapisuje plików w IndexedDB,
 * więc dostaje profil na dysku, jak prawdziwe Safari.
 */
const test = base.extend({
  context: async ({ browserName, browser }, provide, testInfo) => {
    const options = testInfo.project.use;
    // Nie w `test-results`: WebKit nie przyjmuje polskich liter w ścieżce.
    const profile =
      browserName === "webkit"
        ? await mkdtemp(path.join(tmpdir(), "webkit-profile-"))
        : null;
    const context: BrowserContext = profile
      ? await webkit.launchPersistentContext(profile, options)
      : await browser.newContext(options);
    // Przeładowanie z niewysłanymi plikami pyta o potwierdzenie.
    context.on("page", acceptDialogs);
    context.pages().forEach(acceptDialogs);
    await provide(context);
    await context.close();
    if (profile) await rm(profile, { recursive: true, force: true });
  },
});

function acceptDialogs(page: Page) {
  page.on("dialog", (dialog) => void dialog.accept().catch(() => {}));
}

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

/** Zawartość magazynu w przeglądarce. */
const stored = (page: Page) =>
  page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open("event-gallery");
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const count = (name: string) =>
      new Promise<number>((resolve) => {
        if (!db.objectStoreNames.contains(name)) return resolve(0);
        const request = db.transaction(name).objectStore(name).count();
        request.onsuccess = () => resolve(request.result);
      });
    const result = {
      uploads: await count("uploads"),
      files: await count("files"),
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

test("DIAG", async ({ page, context }) => {
  const log: string[] = [];
  const t0 = Date.now();
  const say = (m: string) => log.push(`${Date.now() - t0} ${m}`);
  page.on("request", (r) => { if (/api|gallery|upload/.test(r.url())) say(`> ${r.method()} ${new URL(r.url()).pathname.slice(-60)}`); });
  page.on("requestfailed", (r) => { if (/api|gallery|upload/.test(r.url())) say(`x ${r.method()} ${new URL(r.url()).pathname.slice(-60)} ${r.failure()?.errorText}`); });
  page.on("response", (r) => { if (/api/.test(r.url())) say(`< ${r.status()} ${new URL(r.url()).pathname.slice(-60)}`); });
  page.on("console", (m) => say(`console ${m.text().slice(0, 200)}`));
  page.on("pageerror", (e) => say(`pageerror ${e.message}`));
  const dump = async (label: string) => {
    const state = await page.evaluate(async () => {
      const read = () => new Promise((resolve) => {
        const open = indexedDB.open("event-gallery");
        open.onerror = () => resolve("open error " + open.error);
        open.onsuccess = () => {
          const db = open.result;
          const names = [...db.objectStoreNames];
          if (!names.length) return resolve("no stores");
          const tx = db.transaction(names);
          const out: Record<string, unknown> = {};
          for (const n of names) { const q = tx.objectStore(n).getAll(); q.onsuccess = () => (out[n] = n === "files" ? q.result.length : q.result); }
          tx.oncomplete = () => { db.close(); resolve(out); };
          tx.onerror = () => resolve("tx error " + tx.error);
        };
      });
      return JSON.stringify({ url: location.href, onLine: navigator.onLine, text: document.body.innerText.slice(0, 300), db: await Promise.race([read(), new Promise((r) => setTimeout(() => r("timeout"), 4000))]) });
    }).catch((e) => "evaluate failed " + e.message);
    say(`${label}: ${state}`);
  };
  const { guestLink } = await openUpload(page, "Diagnoza");
  await context.setOffline(true);
  await pick(page, "photo.jpg");
  await expect(row(page, "photo.jpg")).toContainText("Czeka na internet");
  await expect(page.getByText(SAVED)).toBeVisible();
  await dump("zapisane");
  await page.goto(`${guestLink}/gallery`).catch((e) => say("goto offline: " + e.message.slice(0, 150)));
  await dump("po nieudanym przejściu");
  const files = await holdFiles(page);
  await context.setOffline(false);
  say("online");
  await page.goto(`${guestLink}/gallery`).catch((e) => say("goto online: " + e.message.slice(0, 150)));
  await dump("galeria od razu");
  await expect.poll(files.started, { timeout: 6000 }).toBeGreaterThan(0).catch(() => say("brak PUT"));
  await dump("galeria po chwili");
  throw new Error("DIAGNOZA\n" + log.join("\n"));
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
  await admin.getByLabel(/Hasło dla gości/).fill("tajne-haslo");
  await admin.getByRole("button", { name: "Ustaw hasło" }).click();
  await expect(admin.getByText("Zapisano hasło.")).toBeVisible();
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
      "Link się zmienił. Otwórz nowy link albo kod QR, a wyślemy 1 plik.",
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
    "Link się zmienił. Otwórz nowy link albo kod QR, a wyślemy 1 plik.",
  );

  const fresh = await context.newPage();
  await fresh.goto(`${newLink}/upload`);
  await sentAll(fresh, 1);
  await expect(row(page, "photo.jpg")).toHaveCount(0);
  await expectInGallery(fresh, newLink, 1);
});
