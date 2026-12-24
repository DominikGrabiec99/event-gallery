/**
 * Aplikacja z presigned adresami na innym originie (atrapa R2): wysyłka,
 * galeria, pobieranie, eksport, księga do druku i wygasłe linki.
 */
import { expect, test, type Page, type TestInfo } from "@playwright/test";
import { createPanelEvent } from "../helpers/admin-events";
import { downloadZip, removeSavePicker } from "../helpers/download";
import { tiles, uploadAsGuest, wishCards, writeWish } from "../helpers/guest";

const STORAGE = "http://127.0.0.1:3000/event-gallery-media/";
const ORIGINALS = /^http:\/\/127\.0\.0\.1:3000\/.*\/originals\//;
const FILES = ["photo.jpg", "portrait.png", "clip.mp4"];

/** Obraz naprawdę się wczytał (a nie tylko ma adres). */
const loaded = (page: Page, selector: string) =>
  expect
    .poll(() =>
      page
        .locator(selector)
        .first()
        .evaluate((image: HTMLImageElement) => image.naturalWidth),
    )
    .toBeGreaterThan(0);

/**
 * Wygasza linki do oryginałów: żądanie idzie do atrapy z datą sprzed lat, więc
 * to ona odmawia. `once` = tylko pierwsze żądanie o dany plik.
 */
async function expireLinks(page: Page, { once = false } = {}) {
  const state = { on: true, rejected: 0 };
  const seen = new Set<string>();
  await page.route(ORIGINALS, (route) => {
    const url = new URL(route.request().url());
    if (!state.on || (once && seen.has(url.pathname))) return route.continue();
    seen.add(url.pathname);
    state.rejected++;
    url.searchParams.set("X-Amz-Date", "20200101T000000Z");
    return route.continue({ url: url.href });
  });
  return state;
}

/** Liczy wywołania API aplikacji pasujące do wzorca. */
function countRequests(page: Page, pattern: RegExp) {
  const counter = { count: 0 };
  page.on("request", (request) => {
    if (pattern.test(request.url())) counter.count++;
  });
  return counter;
}

async function eventWithFiles(page: Page, testInfo: TestInfo, name: string) {
  const event = await createPanelEvent(page, testInfo, name);
  await uploadAsGuest(page, event.guestLink, FILES, "Ania");
  return event;
}

async function selectAll(page: Page, guestLink: string) {
  await page.goto(`${guestLink}/gallery`);
  await page.waitForLoadState("networkidle");
  await page.getByRole("button", { name: "Zaznacz", exact: true }).click();
  await page.getByRole("button", { name: "Zaznacz wszystkie (3)" }).click();
  await page.getByRole("button", { name: "Pobierz ZIP" }).click();
}

test("wysyłka, galeria, pobieranie i eksport idą prosto do storage", async ({
  page,
}, testInfo) => {
  test.slow();
  await removeSavePicker(page);
  const uploads: string[] = [];
  page.on("request", (request) => {
    if (request.method() === "PUT") uploads.push(request.url());
  });
  const { guestLink, panel } = await eventWithFiles(page, testInfo, "R2");
  expect(uploads.length).toBeGreaterThanOrEqual(FILES.length);
  for (const url of uploads) {
    expect(url.startsWith(STORAGE)).toBe(true);
    expect(url).toContain("X-Amz-Signature=");
  }
  await writeWish(page, guestLink, "Sto lat z chmury");

  await page.goto(`${guestLink}/gallery`);
  await expect(tiles(page)).toHaveCount(3);
  await loaded(page, `img[src^="${STORAGE}"]`);
  await page
    .getByRole("button", { name: /^Zdjęcie/ })
    .first()
    .click();
  const dialog = page.getByRole("dialog", { name: "Podgląd zdjęcia" });
  await loaded(page, '[role="dialog"] img[alt^="Zdjęcie"]');

  // Jeden plik: obca domena, więc pobiera ukryta ramka, a nazwę daje serwer.
  const [single] = await Promise.all([
    page.waitForEvent("download"),
    dialog.getByRole("button", { name: "Pobierz" }).click(),
  ]);
  expect(single.suggestedFilename()).toMatch(/_ania_[0-9a-f]{8}\.(jpg|png)$/);
  expect(await single.failure()).toBeNull();
  await expect(page).toHaveURL(/\/gallery/);

  await selectAll(page, guestLink);
  const zip = await downloadZip(page, "Pobierz ZIP");
  expect(zip.entries).toHaveLength(3);

  await page.goto(`${panel}/export`);
  await page.waitForLoadState("networkidle");
  const pack = await downloadZip(page, "Pobierz paczkę 1");
  // 3 pliki galerii, załącznik wpisu i wpisy.txt.
  expect(pack.entries).toHaveLength(5);

  // Zdjęcia księgi przeglądarka pobiera przez fetch, więc to też test CORS.
  await page.goto(`${panel}/guestbook/print`);
  await expect(page.getByText("Wszystkie zdjęcia przygotowane.")).toBeVisible();
});

test("wygasły link w podglądzie: „Spróbuj ponownie” odświeża listę", async ({
  page,
}, testInfo) => {
  const { guestLink } = await eventWithFiles(page, testInfo, "Wygasl podglad");
  await page.goto(`${guestLink}/gallery`);
  await page.waitForLoadState("networkidle");
  const links = await expireLinks(page);
  await page
    .getByRole("button", { name: /^Zdjęcie/ })
    .first()
    .click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("alert")).toContainText("Nie udało się");
  expect(links.rejected).toBeGreaterThan(0);

  links.on = false;
  const lists = countRequests(page, /\/api\/e\/[^/]+\/media\?/);
  await dialog.getByRole("button", { name: "Spróbuj ponownie" }).click();
  await loaded(page, '[role="dialog"] img[alt^="Zdjęcie"]');
  await expect(dialog.getByRole("alert")).toHaveCount(0);
  expect(lists.count).toBeGreaterThan(0);
});

test("wygasły link na stronie wpisu: świeży wpis bez przeładowania", async ({
  page,
}, testInfo) => {
  const { guestLink, panel } = await createPanelEvent(
    page,
    testInfo,
    "Wygasl wpis",
  );
  await writeWish(page, guestLink, "Wpis z kodu QR");
  const token = guestLink.split("-").pop()!;
  const list = await page.request.get(`/api/e/${token}/wishes`);
  const { items } = (await list.json()) as { items: { id: string }[] };

  const links = await expireLinks(page);
  await page.goto(`${guestLink}/wishes/${items[0].id}`);
  const retry = page.getByRole("button", { name: "Spróbuj ponownie" });
  await expect(retry).toBeVisible();

  links.on = false;
  const reads = countRequests(page, /\/api\/e\/[^/]+\/wishes\/[0-9a-f-]+$/);
  await retry.click();
  await loaded(page, 'article img[alt^="Zdjęcie"]');
  expect(reads.count).toBe(1);

  // Wpis usunięty w międzyczasie: informacja zamiast błędu.
  links.on = true;
  await page.reload();
  await expect(retry).toBeVisible();
  const admin = await page.context().newPage();
  await admin.goto(`${panel}/moderation?type=wishes&status=visible`);
  await admin.waitForLoadState("networkidle");
  await admin.getByRole("button", { name: "Ukryj" }).click();
  await expect(admin.getByText("Ukryto wpis.")).toBeVisible();
  await retry.click();
  await expect(page.getByText("Ten wpis nie jest już dostępny")).toBeVisible();
  await expect(wishCards(page)).toHaveCount(0);
});

test("wygasłe linki w ZIP i eksporcie odnawiają się same", async ({
  page,
}, testInfo) => {
  test.slow();
  await removeSavePicker(page);
  const { guestLink, panel } = await eventWithFiles(
    page,
    testInfo,
    "Wygasl ZIP",
  );

  const links = await expireLinks(page, { once: true });
  const downloads = countRequests(page, /\/api\/e\/[^/]+\/downloads$/);
  await selectAll(page, guestLink);
  const zip = await downloadZip(page, "Pobierz ZIP");
  expect(zip.entries).toHaveLength(3);
  await expect(page.getByText("Pobrano paczkę ZIP (3 pliki)")).toBeVisible();
  expect(links.rejected).toBe(3);
  // Lista i po jednym odnowieniu na plik.
  expect(downloads.count).toBe(4);

  await page.unroute(ORIGINALS);
  const expired = await expireLinks(page, { once: true });
  const exports = countRequests(page, /\/export\/links$/);
  await page.goto(`${panel}/export`);
  await page.waitForLoadState("networkidle");
  const pack = await downloadZip(page, "Pobierz paczkę 1");
  expect(pack.entries.filter((e) => !e.name.endsWith(".txt"))).toHaveLength(3);
  expect(expired.rejected).toBe(3);
  expect(exports.count).toBe(4);
});
