import path from "node:path";
import {
  expect,
  type APIRequestContext,
  type Browser,
  type Page,
  type TestInfo,
} from "@playwright/test";

export const fixture = (name: string) =>
  path.join(__dirname, "..", "fixtures", name);

export const uploadRow = (page: Page, fileName: string) =>
  page
    .getByRole("list", { name: "Wysyłane pliki" })
    .getByRole("listitem")
    .filter({ hasText: fileName });

/** Gość wysyła pliki ze strony startowej i czeka, aż wszystkie dotrą. */
export async function uploadAsGuest(
  page: Page,
  guestLink: string,
  fileNames: string[],
  guestName?: string,
): Promise<void> {
  await page.goto(guestLink);
  if (guestName) await page.getByLabel(/Jak masz na imię/).fill(guestName);
  await page
    .getByLabel("Dodaj zdjęcia i filmy")
    .setInputFiles(fileNames.map(fixture));
  await expect(page).toHaveURL(/\/upload$/);
  await expect(
    page.getByText(`Wysłano wszystko (${fileNames.length})`),
  ).toBeVisible({
    timeout: 30_000,
  });
}

export const tiles = (page: Page) =>
  page.getByRole("list", { name: "Zdjęcia i filmy" }).getByRole("button");

/** Rejestruje zdjęcie w API; `finishUpload` wysyła treść i publikuje. */
export async function registerUpload(
  request: APIRequestContext,
  token: string,
  guestId: string,
  bytes: Buffer,
  /** Inne pola rejestracji, np. typ filmu albo wpis (`wishId`). */
  extra: Record<string, unknown> = {},
) {
  const response = await request.post(`/api/e/${token}/uploads`, {
    data: {
      mime: "image/jpeg",
      sizeBytes: bytes.length,
      guestId,
      ...extra,
    },
  });
  expect(response.status()).toBe(201);
  const upload = (await response.json()) as {
    mediaId: string;
    original: { url: string };
    thumb: { url: string } | null;
  };
  return { ...upload, token, guestId, bytes };
}

export async function finishUpload(
  request: APIRequestContext,
  upload: Awaited<ReturnType<typeof registerUpload>>,
): Promise<void> {
  const put = await request.put(upload.original.url, { data: upload.bytes });
  expect(put.ok()).toBe(true);
  const done = await request.post(
    `/api/e/${upload.token}/uploads/${upload.mediaId}/complete`,
    { data: { guestId: upload.guestId } },
  );
  expect(done.ok()).toBe(true);
}

export async function openGuest(
  browser: Browser,
  testInfo: TestInfo,
  url: string,
) {
  const context = await browser.newContext({ ...testInfo.project.use });
  const page = await context.newPage();
  await page.goto(url);
  return page;
}

export const wishCards = (page: Page) => page.getByRole("article");

/** Wypełnia otwarty formularz wpisu, bez wysyłania. */
export async function fillWish(page: Page, body: string, file = "photo.jpg") {
  await page.getByLabel("Podpis").fill("Ania");
  await page.getByLabel("Życzenia").fill(body);
  await page.getByLabel("Dodaj zdjęcie lub film").setInputFiles(fixture(file));
}

export async function writeWish(page: Page, guestLink: string, body: string) {
  await page.goto(`${guestLink}/wishes/new`);
  await page.waitForLoadState("networkidle");
  await fillWish(page, body);
  await page.getByRole("button", { name: "Dodaj wpis" }).click();
  await expect(page).toHaveURL(/\/wishes$/);
  await expect(
    wishCards(page)
      .filter({ hasText: body })
      .getByRole("button", { name: "Pokaż zdjęcie" }),
  ).toBeVisible({ timeout: 30_000 });
}

/** Z ekranu wysyłania do nowego wpisu linkami, więc kolejka zostaje w pamięci. */
export async function goToNewWish(page: Page) {
  await page.getByRole("link", { name: "Wróć" }).click();
  await page.getByRole("link", { name: "Księga gości" }).click();
  await page.getByRole("link", { name: "Wpisz życzenia" }).click();
}

/**
 * Wpis przez API, bez klikania formularza. Z plikiem publikuje się po wysłaniu
 * załącznika; `thumb` to miniatura, którą zwykle robi przeglądarka.
 */
export async function addWish(
  request: APIRequestContext,
  token: string,
  wish: {
    body: string;
    guestName?: string;
    file?: { bytes: Buffer; mime?: string; thumb?: Buffer };
  },
): Promise<string> {
  const guestId = crypto.randomUUID();
  const { body, guestName = "Ania", file } = wish;
  const response = await request.post(`/api/e/${token}/wishes`, {
    data: { guestId, guestName, body, withAttachment: Boolean(file) },
  });
  expect(response.status()).toBe(201);
  const { wishId } = (await response.json()) as { wishId: string };
  if (file) {
    const upload = await registerUpload(request, token, guestId, file.bytes, {
      wishId,
      mime: file.mime ?? "image/jpeg",
      thumbSizeBytes: file.thumb?.length,
    });
    if (file.thumb) {
      const put = await request.put(upload.thumb!.url, {
        data: file.thumb,
        headers: { "content-type": "image/jpeg" },
      });
      expect(put.ok()).toBe(true);
    }
    await finishUpload(request, upload);
  }
  return wishId;
}

/**
 * Wolne łącze: strona jest już widoczna, ale skrypty dopiero się wczytują.
 * `interact` działa na takiej stronie, potem skrypty dochodzą.
 */
export async function beforeScripts(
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

/**
 * Układ 360 px: strona nie przewija się w poziomie. Porównujemy z szerokością
 * okna, bo na profilu telefonu `innerWidth` rośnie razem z treścią.
 */
export async function expectNoSideScroll(page: Page): Promise<void> {
  await page.setViewportSize({ width: 360, height: 740 });
  await expect
    .poll(() => page.evaluate(() => document.documentElement.scrollWidth))
    .toBeLessThanOrEqual(360);
}
