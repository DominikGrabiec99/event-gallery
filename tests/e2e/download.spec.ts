import { readFile } from "node:fs/promises";
import { expect, test, type Page, type TestInfo } from "@playwright/test";
import { createEventViaForm, uniqueEventName } from "../helpers/admin-events";
import {
  finishUpload,
  fixture,
  registerUpload,
  tiles,
  uploadAsGuest,
} from "../helpers/guest";
import { listZipEntries } from "../helpers/zip";

const THREE_FILES = ["photo.jpg", "portrait.png", "clip.mp4"];
const NAME_PATTERN =
  /^\d{4}-\d{2}-\d{2}_\d{2}-\d{2}-\d{2}_ania_[0-9a-f]{8}\.(jpg|png|mp4)$/;

type SharedFile = { name: string; type: string };
type ShareWindow = Window & { __shared?: SharedFile[][] };

const onlyOn = (testInfo: TestInfo, project: "desktop" | "pixel") =>
  test.skip(testInfo.project.name !== project, `Tylko ${project}`);

/** Udaje arkusz udostępniania; `abortFirst` = gość zamyka go za pierwszym razem. */
async function stubWebShare(page: Page, { abortFirst = false } = {}) {
  await page.addInitScript((abort) => {
    let shouldAbort = abort;
    const shared: SharedFile[][] = [];
    (window as ShareWindow).__shared = shared;
    Object.defineProperty(Navigator.prototype, "canShare", {
      configurable: true,
      value: () => true,
    });
    Object.defineProperty(Navigator.prototype, "share", {
      configurable: true,
      value: async (data: ShareData) => {
        if (shouldAbort) {
          shouldAbort = false;
          throw new DOMException("cancel", "AbortError");
        }
        shared.push(
          (data.files ?? []).map(({ name, type }) => ({ name, type })),
        );
      },
    });
  }, abortFirst);
}

async function removeWebShare(page: Page) {
  await page.addInitScript(() => {
    for (const key of ["share", "canShare"]) {
      Object.defineProperty(Navigator.prototype, key, {
        configurable: true,
        value: undefined,
      });
    }
  });
}

/** Bez okna „Zapisz jako” — ZIP pobiera się jak zwykły plik. */
async function removeSavePicker(page: Page) {
  await page.addInitScript(() => {
    Object.defineProperty(window, "showSaveFilePicker", { value: undefined });
  });
}

const shared = (page: Page) =>
  page.evaluate(() => (window as ShareWindow).__shared ?? []);

async function createGallery(
  page: Page,
  testInfo: TestInfo,
  name: string,
  files = THREE_FILES,
) {
  const guestLink = await createEventViaForm(page, {
    name: uniqueEventName(testInfo, name),
  });
  if (files.length) await uploadAsGuest(page, guestLink, files, "Ania");
  return guestLink;
}

async function selectAll(page: Page, guestLink: string, count: number) {
  await page.goto(`${guestLink}/gallery`);
  await expect(tiles(page)).toHaveCount(count);
  await page.getByRole("button", { name: "Zaznacz", exact: true }).click();
  await page
    .getByRole("button", { name: `Zaznacz wszystkie (${count})` })
    .click();
  await expect(page.getByText(`Zaznaczono ${count} ·`)).toBeVisible();
}

test("tryb zaznaczania: licznik, zaznacz wszystkie i wyjście", async ({
  page,
}, testInfo) => {
  const guestLink = await createGallery(page, testInfo, "Zaznaczanie");
  await page.goto(`${guestLink}/gallery`);
  await expect(tiles(page)).toHaveCount(3);
  await page.getByRole("button", { name: "Zaznacz", exact: true }).click();
  const download = page.getByRole("button", {
    name: /Pobierz (ZIP|plik)|Zapisz w telefonie/,
  });
  await expect(download).toBeDisabled();
  await expect(page.getByRole("link", { name: /Wysłane pliki/ })).toBeHidden();

  await tiles(page).first().click();
  await expect(tiles(page).first()).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByText("Zaznaczono 1 ·")).toBeVisible();
  await expect(download).toBeEnabled();

  await page.getByRole("button", { name: "Zaznacz wszystkie (3)" }).click();
  await expect(page.getByText("Zaznaczono 3 ·")).toBeVisible();
  await page.getByRole("button", { name: "Odznacz wszystkie" }).click();
  await expect(download).toBeDisabled();

  await page.keyboard.press("Escape");
  await expect(download).toHaveCount(0);
  await expect(tiles(page).first()).not.toHaveAttribute("aria-pressed");
});

async function downloadZip(page: Page, button: string) {
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: button }).click(),
  ]);
  return {
    name: download.suggestedFilename(),
    entries: listZipEntries(await readFile(await download.path())),
  };
}

test("komputer pobiera zaznaczone pliki jako ZIP", async ({
  page,
}, testInfo) => {
  onlyOn(testInfo, "desktop");
  await removeSavePicker(page);
  const guestLink = await createGallery(page, testInfo, "ZIP");
  await selectAll(page, guestLink, 3);
  await page.getByRole("button", { name: "Pobierz ZIP" }).click();

  const zip = await downloadZip(page, "Pobierz ZIP");
  expect(zip.name).toMatch(/^zip-.*_\d{4}-\d{2}-\d{2}\.zip$/);
  expect(zip.entries).toHaveLength(3);
  for (const entry of zip.entries) expect(entry.name).toMatch(NAME_PATTERN);
  await expect(page.getByText("Pobrano paczkę ZIP (3 pliki)")).toBeVisible();

  await page.getByRole("button", { name: "Gotowe" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Zaznacz", exact: true }),
  ).toBeVisible();
});

test("częściowy błąd ZIP: brakujące pliki można pobrać osobno", async ({
  page,
}, testInfo) => {
  onlyOn(testInfo, "desktop");
  await removeSavePicker(page);
  const guestLink = await createGallery(page, testInfo, "ZIP błąd");
  await selectAll(page, guestLink, 3);
  const broken = /\/api\/dev-storage\/.*\.png\?download=/;
  await page.route(broken, (route) => route.fulfill({ status: 500 }));
  await page.getByRole("button", { name: "Pobierz ZIP" }).click();

  const zip = await downloadZip(page, "Pobierz ZIP");
  expect(zip.entries).toHaveLength(2);
  await expect(page.getByText("Nie udało się dodać 1 pliku.")).toBeVisible();

  await page.unroute(broken);
  const missing = await downloadZip(page, "Pobierz brakujące jako ZIP");
  expect(missing.entries.map((entry) => entry.name)).toEqual([
    expect.stringMatching(/\.png$/),
  ]);
  await expect(page.getByText("Nie udało się dodać")).toHaveCount(0);
});

test("telefon: przygotuj i zapisz przez Web Share", async ({
  page,
}, testInfo) => {
  onlyOn(testInfo, "pixel");
  await stubWebShare(page);
  const guestLink = await createGallery(page, testInfo, "Share");
  await selectAll(page, guestLink, 3);
  await page.getByRole("button", { name: "Zapisz w telefonie" }).click();
  await page.getByRole("button", { name: "Przygotuj" }).click();
  const save = page.getByRole("button", { name: "Zapisz 3" });
  await expect(save).toBeVisible();
  // Przygotowane pliki nie giną od przypadkowego Esc.
  await page.keyboard.press("Escape");
  await save.click();
  await expect(page.getByText("Gotowe — zapisano 3 pliki")).toBeVisible();

  const [pack] = await shared(page);
  expect(pack.map((file) => file.type).sort()).toEqual([
    "image/jpeg",
    "image/png",
    "video/mp4",
  ]);
  for (const file of pack) expect(file.name).toMatch(NAME_PATTERN);
});

test("telefon: 16 plików to paczki 15 + 1", async ({
  page,
  request,
}, testInfo) => {
  onlyOn(testInfo, "pixel");
  await stubWebShare(page);
  const guestLink = await createGallery(page, testInfo, "Paczki", []);
  const token = guestLink.slice(-10);
  const bytes = await readFile(fixture("photo.jpg"));
  for (let index = 0; index < 16; index++) {
    await finishUpload(
      request,
      await registerUpload(
        request,
        token,
        "5d3c1f0e-8b7a-4c6d-9e2f-1a2b3c4d5e6f",
        bytes,
      ),
    );
  }

  await selectAll(page, guestLink, 16);
  await page.getByRole("button", { name: "Zapisz w telefonie" }).click();
  await expect(page.getByText("Paczka 1 z 2")).toBeVisible();
  await page.getByRole("button", { name: "Przygotuj" }).click();
  await page.getByRole("button", { name: "Zapisz 15" }).click();
  // Następna paczka przygotowuje się sama.
  await page.getByRole("button", { name: "Zapisz 1", exact: true }).click();
  await expect(page.getByText("Gotowe — zapisano 16 plików")).toBeVisible();
  expect((await shared(page)).map((pack) => pack.length)).toEqual([15, 1]);
});

test("telefon: zamknięcie arkusza zostawia pliki gotowe do zapisu", async ({
  page,
}, testInfo) => {
  onlyOn(testInfo, "pixel");
  await stubWebShare(page, { abortFirst: true });
  const guestLink = await createGallery(page, testInfo, "Anulowanie", [
    "photo.jpg",
  ]);
  await selectAll(page, guestLink, 1);
  await page.getByRole("button", { name: "Zapisz w telefonie" }).click();
  await page.getByRole("button", { name: "Przygotuj" }).click();
  const save = page.getByRole("button", { name: "Zapisz 1", exact: true });
  await save.click();
  await expect(save).toBeVisible();
  expect(await shared(page)).toEqual([]);
  await save.click();
  await expect(page.getByText("Gotowe — zapisano 1 plik")).toBeVisible();
});

test("telefon bez Web Share pobiera pliki po kolei", async ({
  page,
}, testInfo) => {
  onlyOn(testInfo, "pixel");
  await removeWebShare(page);
  const guestLink = await createGallery(page, testInfo, "Bez share", [
    "photo.jpg",
    "portrait.png",
  ]);
  await selectAll(page, guestLink, 2);
  await page.getByRole("button", { name: "Pobierz pliki" }).click();
  const downloads: string[] = [];
  page.on("download", (download) =>
    downloads.push(download.suggestedFilename()),
  );
  await page.getByRole("button", { name: "Pobierz 2 pliki" }).click();
  await expect(page.getByText("Rozpoczęto pobieranie: 2 pliki")).toBeVisible();
  await expect.poll(() => downloads.length).toBe(2);
  for (const name of downloads) expect(name).toMatch(NAME_PATTERN);
});

test("pojedynczy plik pobiera się z podglądu", async ({ page }, testInfo) => {
  onlyOn(testInfo, "desktop");
  const guestLink = await createGallery(page, testInfo, "Jeden", ["photo.jpg"]);
  await page.goto(`${guestLink}/gallery`);
  await tiles(page).first().click();
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Pobierz" }).click(),
  ]);
  expect(download.suggestedFilename()).toMatch(NAME_PATTERN);
  await page.getByRole("button", { name: "Gotowe" }).click();
  await expect(page.getByRole("dialog")).toContainText("1 / 1");
});

test("organizator może wyłączyć pobieranie", async ({
  page,
  request,
}, testInfo) => {
  const guestLink = await createEventViaForm(page, {
    name: uniqueEventName(testInfo, "Bez pobierania"),
    allowDownload: false,
  });
  await uploadAsGuest(page, guestLink, ["photo.jpg"]);

  await page.goto(`${guestLink}/gallery`);
  await expect(tiles(page)).toHaveCount(1);
  await expect(
    page.getByRole("button", { name: "Zaznacz", exact: true }),
  ).toHaveCount(0);
  await tiles(page).first().click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await expect(page.getByRole("button", { name: "Pobierz" })).toHaveCount(0);

  const response = await request.post(
    `/api/e/${guestLink.slice(-10)}/downloads`,
    { data: { mediaIds: ["7c9e6679-7425-40de-944b-e07fc1f90ae7"] } },
  );
  expect(response.status()).toBe(403);
  expect((await response.json()).error.code).toBe("DOWNLOAD_DISABLED");
});

test("API pobierania waliduje dane i zwraca linki z nazwą pliku", async ({
  page,
  request,
}, testInfo) => {
  const guestLink = await createGallery(page, testInfo, "API pobierania", [
    "photo.jpg",
  ]);
  const api = `/api/e/${guestLink.slice(-10)}`;
  for (const mediaIds of [[], ["nie-uuid"]]) {
    const invalid = await request.post(`${api}/downloads`, {
      data: { mediaIds },
    });
    expect(invalid.status()).toBe(400);
  }

  const { items } = await (await request.get(`${api}/media`)).json();
  const foreign = "7c9e6679-7425-40de-944b-e07fc1f90ae7";
  const response = await request.post(`${api}/downloads`, {
    data: { mediaIds: [foreign, items[0].id] },
  });
  const { files, missingIds } = await response.json();
  expect(missingIds).toEqual([foreign]);
  expect(files).toHaveLength(1);

  const file = await request.get(files[0].url);
  expect(file.headers()["content-disposition"]).toContain("attachment;");
  expect(file.headers()["content-disposition"]).toContain(
    `filename*=UTF-8''${files[0].filename}`,
  );
});
