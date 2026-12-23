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
) {
  const response = await request.post(`/api/e/${token}/uploads`, {
    data: { mime: "image/jpeg", sizeBytes: bytes.length, guestId },
  });
  expect(response.status()).toBe(201);
  const upload = (await response.json()) as {
    mediaId: string;
    original: { url: string };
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

export async function writeWish(page: Page, guestLink: string, body: string) {
  await page.goto(`${guestLink}/wishes/new`);
  await page.waitForLoadState("networkidle");
  await page.getByLabel("Podpis").fill("Ania");
  await page.getByLabel("Życzenia").fill(body);
  await page
    .getByLabel("Dodaj zdjęcie lub film")
    .setInputFiles(fixture("photo.jpg"));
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
