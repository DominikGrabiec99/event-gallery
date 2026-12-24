import { readFile } from "node:fs/promises";
import { type Page, type TestInfo } from "@playwright/test";
import { expect, test } from "../helpers/test";
import {
  ACCESS_LOGIN_REDIRECT,
  createPanelEvent,
  saveSettings,
  SESSION_EXPIRED,
} from "../helpers/admin-events";
import {
  downloadZip,
  onlyOn,
  removeSavePicker,
  stubSavePicker,
} from "../helpers/download";
import { openGuest, tiles, uploadAsGuest, writeWish } from "../helpers/guest";
import { listZipEntries, readZipEntry } from "../helpers/zip";

const WISHES = "ksiega-gosci/wpisy.txt";
const OPTION = "Dołącz ukryte i oczekujące";
const CLOSE_WARNING = /Nie zamykaj karty i nie usypiaj komputera/;

const packCard = (page: Page, title: string) =>
  page
    .getByRole("list", { name: "Paczki" })
    .getByRole("listitem", { name: title, exact: true });

const names = (entries: { name: string }[]) =>
  entries.map((entry) => entry.name).sort();

/** Nazwa pliku wysłanego przez „Anię” w danym folderze archiwum. */
const exported = (folder: string, extension: string) =>
  expect.stringMatching(
    new RegExp(
      `^${folder}\\d{4}-\\d{2}-\\d{2}_\\d{2}-\\d{2}-\\d{2}_ania_[0-9a-f]{8}\\.${extension}$`,
    ),
  );

async function openExport(page: Page, panel: string) {
  await page.goto(`${panel}/export`);
  await page.waitForLoadState("networkidle");
}

/** Ukrywa najnowszy plik galerii w moderacji. */
async function hideNewest(page: Page, panel: string) {
  await page.goto(`${panel}/moderation`);
  await page.waitForLoadState("networkidle");
  await tiles(page).first().click();
  await page.getByRole("dialog").getByRole("button", { name: "Ukryj" }).click();
  await expect(page.getByText("Ukryto")).toBeVisible();
}

/** Galeria z trzema plikami gościa i strona eksportu jej wydarzenia. */
async function exportOfGallery(page: Page, testInfo: TestInfo, name: string) {
  const { guestLink, panel } = await createPanelEvent(page, testInfo, name);
  await uploadAsGuest(
    page,
    guestLink,
    ["photo.jpg", "portrait.png", "clip.mp4"],
    "Ania",
  );
  await openExport(page, panel);
  return panel;
}

/** Pliki w OPFS: nazwa i zawartość. */
const savedFiles = (page: Page) =>
  page.evaluate(async () => {
    const root = await navigator.storage.getDirectory();
    const files: { name: string; bytes: number[] }[] = [];
    for await (const [name, handle] of (
      root as unknown as {
        entries(): AsyncIterable<[string, FileSystemFileHandle]>;
      }
    ).entries()) {
      const file = await handle.getFile();
      files.push({
        name,
        bytes: Array.from(new Uint8Array(await file.arrayBuffer())),
      });
    }
    return files;
  });

test("ZIP ma foldery według statusu i spis wpisów; opcja nie dubluje plików", async ({
  page,
}, testInfo) => {
  onlyOn(testInfo, "desktop");
  test.slow();
  await removeSavePicker(page);
  const { guestLink, panel } = await createPanelEvent(
    page,
    testInfo,
    "Eksport",
  );
  await uploadAsGuest(page, guestLink, ["photo.jpg"], "Ania");
  await uploadAsGuest(page, guestLink, ["portrait.png"]);
  await writeWish(page, guestLink, "Sto lat młodej parze");

  // Najnowszy plik galerii (PNG) ukrywamy, a kolejny czeka na akceptację.
  await hideNewest(page, panel);
  await saveSettings(page, panel, () =>
    page.getByLabel("Pliki i wpisy wymagają mojej akceptacji").check(),
  );
  await uploadAsGuest(page, guestLink, ["clip.mp4"]);

  await openExport(page, panel);
  await expect(page.getByText(/^2 pliki ·/).first()).toBeVisible();
  const published = await downloadZip(page, "Pobierz paczkę 1");
  expect(published.name).toMatch(/_calosc_\d{4}-\d{2}-\d{2}_cz1\.zip$/);
  expect(names(published.entries)).toEqual(
    [exported("", "jpg"), exported("ksiega-gosci/", "jpg"), WISHES].sort(),
  );
  const text = new TextDecoder().decode(readZipEntry(published.data, WISHES));
  const attachment = names(published.entries).find(
    (name) => name.startsWith("ksiega-gosci/") && name !== WISHES,
  );
  expect(text).toContain("Sto lat młodej parze");
  expect(text).toContain(`Załącznik: ${attachment}`);

  // Włączenie opcji: pobrana paczka zostaje, dochodzą tylko nowe pliki.
  await page.getByLabel(OPTION).check();
  await expect(page.getByText(/^4 pliki ·/).first()).toBeVisible();
  await expect(packCard(page, "Paczka 1")).toContainText("Przekazano");
  const rest = await downloadZip(page, "Pobierz paczkę 2");
  expect(names(rest.entries)).toEqual([
    exported("oczekujace/", "mp4"),
    exported("ukryte/", "png"),
  ]);

  // Od zera z opcją: wszystko w jednej paczce.
  await page.evaluate(() => localStorage.clear());
  await openExport(page, panel);
  await page.getByLabel(OPTION).check();
  await expect(page.getByText(/^4 pliki ·/).first()).toBeVisible();
  const all = await downloadZip(page, "Pobierz paczkę 1");
  expect(all.entries).toHaveLength(5);
  await expect(
    page.getByText(/Wszystkie paczki przekazano do pobrania/),
  ).toBeVisible();
});

test("nieudany plik trafia do paczki brakujących, a odświeżenie pamięta pobrane", async ({
  page,
}, testInfo) => {
  onlyOn(testInfo, "desktop");
  await removeSavePicker(page);
  const panel = await exportOfGallery(page, testInfo, "Braki");
  const broken = /\/api\/dev-storage\/.*\.png\?download=/;
  await page.route(broken, (route) => route.fulfill({ status: 500 }));

  const first = await downloadZip(page, "Pobierz paczkę 1");
  expect(first.entries).toHaveLength(3);
  await expect(packCard(page, "Paczka 1")).toContainText(
    "Nie udało się dodać: 1 plik.",
  );
  await expect(packCard(page, "Paczka 2 (brakujące)")).toContainText(
    "Nie pobrana",
  );

  await page.unroute(broken);
  await openExport(page, panel);
  await expect(packCard(page, "Paczka 1")).toContainText(
    "Przekazano do pobrania",
  );
  const missing = await downloadZip(page, "Pobierz paczkę 2");
  expect(missing.name).toMatch(/_brakujace_cz2\.zip$/);
  expect(names(missing.entries)).toEqual([exported("", "png")]);
  await expect(
    page.getByText(/Wszystkie paczki przekazano do pobrania/),
  ).toBeVisible();

  const [again] = await Promise.all([
    page.waitForEvent("download"),
    packCard(page, "Paczka 1")
      .getByRole("button", { name: "Pobierz ponownie" })
      .click(),
  ]);
  expect(listZipEntries(await readFile(await again.path()))).toHaveLength(3);
});

test("lista dzieli się na paczki według rozmiaru", async ({
  page,
}, testInfo) => {
  onlyOn(testInfo, "desktop");
  await removeSavePicker(page);
  await page.route(/\/export\/files\?/, async (route) => {
    const response = await route.fetch();
    const body = (await response.json()) as {
      items: { sizeBytes: number }[];
    };
    for (const item of body.items) item.sizeBytes = 300 * 1024 * 1024;
    await route.fulfill({ response, json: body });
  });
  await exportOfGallery(page, testInfo, "Podział");

  // Bez okna zapisu paczka ma najwyżej 500 MB, mimo limitu 2048 MB.
  await expect(page.getByText(/w Chrome lub Edge/i)).toBeVisible();
  for (const number of [1, 2, 3]) {
    await expect(packCard(page, `Paczka ${number}`)).toContainText("1 plik");
  }
  await expect(packCard(page, "Paczka 4")).toHaveCount(0);
});

test("zapis strumieniem do pliku i anulowanie", async ({ page }, testInfo) => {
  onlyOn(testInfo, "desktop");
  await stubSavePicker(page);
  await exportOfGallery(page, testInfo, "Strumień");

  // Jeden plik wisi: w tym czasie anulujemy.
  const files = /\/api\/dev-storage\/.*\.png\?download=/;
  await page.route(files, () => {});
  await page.getByRole("button", { name: "Pobierz paczkę 1" }).click();
  await expect(page.getByText(CLOSE_WARNING)).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Odśwież listę" }),
  ).toBeDisabled();
  await packCard(page, "Paczka 1")
    .getByRole("button", { name: "Anuluj" })
    .click();
  await expect(packCard(page, "Paczka 1")).toContainText("Nie pobrana");
  await expect(page.getByText(CLOSE_WARNING)).toHaveCount(0);
  // Przerwany zapis nie zostawia danych (plik tymczasowy znika chwilę po anulowaniu).
  await expect(async () => {
    for (const file of await savedFiles(page)) expect(file.bytes).toEqual([]);
  }).toPass({ timeout: 10_000 });

  await page.unroute(files);
  await page.getByRole("button", { name: "Pobierz paczkę 1" }).click();
  await expect(packCard(page, "Paczka 1")).toContainText(/Pobrana \d/);
  await expect(page.getByText("Wszystkie paczki pobrane.")).toBeVisible();
  const [saved] = await savedFiles(page);
  expect(saved.name).toMatch(/_calosc_.*_cz1\.zip$/);
  expect(listZipEntries(new Uint8Array(saved.bytes))).toHaveLength(4);
});

test("telefon: informacja o komputerze i same wpisy (TXT)", async ({
  page,
}, testInfo) => {
  onlyOn(testInfo, "pixel");
  const { panel } = await createPanelEvent(page, testInfo, "Eksport telefon");
  await openExport(page, panel);
  await expect(page.getByText(/Otwórz tę stronę na komputerze/)).toBeVisible();
  await expect(page.getByText("Nie ma jeszcze plików")).toBeVisible();

  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Pobierz same wpisy (TXT)" }).click(),
  ]);
  expect(download.suggestedFilename()).toMatch(/_wpisy\.txt$/);
  const text = await readFile(await download.path(), "utf8");
  expect(text.startsWith("\uFEFFKsięga gości:")).toBe(true);
  expect(text).toContain("Brak wpisów.\r\n");
});

test("odpowiedź 200 z HTML zamiast zdjęcia nie trafia do archiwum", async ({
  page,
}, testInfo) => {
  onlyOn(testInfo, "desktop");
  await removeSavePicker(page);
  await exportOfGallery(page, testInfo, "HTML");
  await page.route(/\/api\/dev-storage\/.*\.png\?download=/, (route) =>
    route.fulfill({ contentType: "text/html", body: "<h1>Logowanie</h1>" }),
  );

  const zip = await downloadZip(page, "Pobierz paczkę 1");
  expect(zip.entries.map((entry) => entry.name)).not.toContainEqual(
    exported("", "png"),
  );
  expect(zip.entries).toHaveLength(3);
  await expect(packCard(page, "Paczka 2 (brakujące)")).toBeVisible();
  await expect(page.getByText(/Wszystkie paczki/)).toHaveCount(0);
});

test("nowy wpis unieważnia spis; wydarzenie z samymi wpisami", async ({
  page,
  browser,
}, testInfo) => {
  onlyOn(testInfo, "desktop");
  const { guestLink, panel } = await createPanelEvent(page, testInfo, "Spis");
  const outdated = page.getByText("Spis wpisów jest nieaktualny.");
  const txt = page.getByRole("button", { name: "Pobierz same wpisy (TXT)" });
  const downloadText = async () => {
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      txt.click(),
    ]);
    return readFile(await download.path(), "utf8");
  };
  const refresh = () =>
    page.getByRole("button", { name: "Odśwież listę" }).click();

  await openExport(page, panel);
  await downloadText();
  await expect(outdated).toHaveCount(0);

  const guest = await openGuest(browser, testInfo, `${guestLink}/wishes/new`);
  await guest.waitForLoadState("networkidle");
  await guest.getByLabel("Podpis").fill("Ola");
  await guest.getByLabel("Życzenia").fill("Gorzko, gorzko");
  await guest.getByRole("button", { name: "Dodaj wpis" }).click();
  await expect(guest).toHaveURL(/\/wishes$/);

  await refresh();
  await expect(outdated).toBeVisible();
  expect(await downloadText()).toContain("Gorzko, gorzko");
  await expect(outdated).toHaveCount(0);
  await guest.context().close();
});

test("po komplecie nowy wpis usuwa komunikat o komplecie", async ({
  page,
}, testInfo) => {
  onlyOn(testInfo, "desktop");
  await removeSavePicker(page);
  const { guestLink, panel } = await createPanelEvent(
    page,
    testInfo,
    "Komplet",
  );
  await uploadAsGuest(page, guestLink, ["photo.jpg"], "Ania");
  await openExport(page, panel);
  await downloadZip(page, "Pobierz paczkę 1");
  const complete = page.getByText(
    /Wszystkie paczki przekazano.*Sprawdzono o \d{2}:\d{2}/,
  );
  await expect(complete).toBeVisible();

  const other = await page.context().newPage();
  await writeWish(other, guestLink, "Po pobraniu");
  await page.getByRole("button", { name: "Odśwież listę" }).click();
  await expect(page.getByText("Spis wpisów jest nieaktualny.")).toBeVisible();
  await expect(complete).toHaveCount(0);
});

test("ponowne pobranie obejmuje plik ukryty później, a druga karta widzi paczki", async ({
  page,
}, testInfo) => {
  onlyOn(testInfo, "desktop");
  test.slow();
  await removeSavePicker(page);
  const panel = await exportOfGallery(page, testInfo, "Ponownie");
  const other = await page.context().newPage();
  await removeSavePicker(other);
  await openExport(other, panel);
  await expect(packCard(other, "Paczka 1")).toContainText("Nie pobrana");

  await downloadZip(page, "Pobierz paczkę 1");
  await expect(packCard(other, "Paczka 1")).toContainText("Przekazano");
  await other.close();

  await hideNewest(page, panel);

  // Opcja wyłączona: archiwum uboższe, o czym panel mówi wprost.
  await openExport(page, panel);
  const poorer = await downloadZip(page, "Pobierz ponownie");
  expect(poorer.entries).toHaveLength(3);
  await expect(
    page.getByText(/Nowe archiwum paczki 1 ma mniej plików.*1 plik/),
  ).toBeVisible();

  // Opcja włączona: ukryty plik jest w nowym archiwum (w nowej paczce).
  await page.getByLabel(OPTION).check();
  const rest = await downloadZip(page, "Pobierz paczkę 2");
  expect(rest.entries).toHaveLength(1);
  expect(rest.entries[0].name).toMatch(/^ukryte\//);

  // A w paczce pobranej z opcją zostaje mimo jej wyłączenia.
  await page.getByLabel(OPTION).uncheck();
  const [again] = await Promise.all([
    page.waitForEvent("download"),
    packCard(page, "Paczka 2")
      .getByRole("button", { name: "Pobierz ponownie" })
      .click(),
  ]);
  expect(listZipEntries(await readFile(await again.path()))).toHaveLength(1);
});

test("same uszkodzone pliki: pominięcie odblokowuje, a panel je nazywa", async ({
  page,
}, testInfo) => {
  onlyOn(testInfo, "desktop");
  test.slow();
  await removeSavePicker(page);
  await exportOfGallery(page, testInfo, "Uszkodzone");
  await page.route(/\/api\/dev-storage\/.*\?download=/, (route) =>
    route.fulfill({ body: "x" }),
  );
  const card = (title: string) => packCard(page, title);
  const skip = page.getByRole("button", {
    name: "Pomiń nieudane i pobierz resztę",
  });

  await page.getByRole("button", { name: "Pobierz paczkę 1" }).click();
  // Każdy z trzech plików ma trzy próby z przerwami.
  const slow = { timeout: 30_000 };
  await expect(card("Paczka 1")).toContainText("może być uszkodzony", slow);
  await skip.click();
  await expect(card("Paczka 1")).toContainText("Nic nie zapisano", slow);

  // Brakujące są tak samo zepsute: po pominięciu trafiają na listę z nazwami.
  await page.getByRole("button", { name: "Pobierz paczkę 2" }).click();
  await skip.click({ timeout: slow.timeout });
  const lost = page.getByRole("region", { name: "Nie da się pobrać: 3 pliki" });
  await expect(lost.getByRole("listitem")).toHaveCount(3, slow);
  await expect(lost.getByRole("listitem").first()).toContainText(
    /_ania_[0-9a-f]{8}\.\w+ — Ania/,
  );
  await expect(
    page.getByRole("button", { name: /^Pobierz paczkę/ }),
  ).toHaveCount(0);
  await expect(page.getByText(/Wszystkie paczki/)).toHaveCount(0);
});

test("wygasła sesja przerywa eksport bez strat, a po zalogowaniu go dokańcza", async ({
  page,
}, testInfo) => {
  onlyOn(testInfo, "desktop");
  test.slow();
  await removeSavePicker(page);
  const panel = await exportOfGallery(page, testInfo, "Sesja");
  const downloads: string[] = [];
  page.on("download", (download) =>
    downloads.push(download.suggestedFilename()),
  );
  const expired = page.getByRole("alert").filter({ hasText: SESSION_EXPIRED });
  const login = page.getByRole("link", { name: "Zaloguj się w nowej karcie" });
  const card = packCard(page, "Paczka 1");
  const expire = (url: string) =>
    page.route(url, (route) => route.fulfill(ACCESS_LOGIN_REDIRECT));

  // Sesja ważna przy starcie paczki, wygasa przy pierwszych linkach.
  await expire("**/export/links");
  await page.getByRole("button", { name: "Pobierz paczkę 1" }).click();
  await expect(card).toContainText(SESSION_EXPIRED);
  await expect(card).toContainText("Nie pobrana");
  await expect(login).toHaveAttribute("href", "/admin");
  await expect(login).toHaveAttribute("target", "_blank");
  await expect(
    page.getByRole("button", { name: "Pomiń nieudane i pobierz resztę" }),
  ).toHaveCount(0);
  await expect(packCard(page, "Paczka 2 (brakujące)")).toHaveCount(0);
  await expect(page.getByText(/Nie da się pobrać/)).toHaveCount(0);
  await expect(page.getByText(/Wszystkie paczki/)).toHaveCount(0);

  // Wygasła już przed kliknięciem: komunikat bez pobierania czegokolwiek.
  await expire("**/api/admin/session");
  await card.getByRole("button", { name: "Spróbuj ponownie" }).click();
  await expect(expired).toBeVisible();
  expect(downloads).toEqual([]);

  // Sam spis wpisów i odświeżenie listy też mówią o sesji.
  await expire("**/export/wishes*");
  await page.getByRole("button", { name: "Pobierz same wpisy (TXT)" }).click();
  await expect(expired).toHaveCount(2);
  await expire("**/export/files*");
  await page.getByRole("button", { name: "Odśwież listę" }).click();
  await expect(expired).toHaveCount(3);
  expect(downloads).toEqual([]);

  // Po zalogowaniu (w innej karcie) ta sama strona kończy paczkę.
  await page.unrouteAll();
  await page.getByRole("button", { name: "Odśwież listę" }).click();
  await expect(expired).toHaveCount(2);
  const pack = await downloadZip(page, "Spróbuj ponownie");
  expect(pack.entries).toHaveLength(4);
  await expect(
    page.getByText(/Wszystkie paczki przekazano do pobrania/),
  ).toBeVisible();

  // Po przeładowaniu strony nic nie jest oznaczone jako stracone.
  await openExport(page, panel);
  await expect(page.getByText(/Nie da się pobrać/)).toHaveCount(0);
  await expect(packCard(page, "Paczka 2 (brakujące)")).toHaveCount(0);
});
