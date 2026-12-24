import { readFile } from "node:fs/promises";
import { type Page } from "@playwright/test";
import { expect, test } from "../helpers/test";
import { createPanelEvent } from "../helpers/admin-events";
import { openStoringContext } from "../helpers/context";
import { onlyOn, stubSavePicker } from "../helpers/download";
import {
  expectNoSideScroll,
  fixture,
  registerUpload,
  uploadAsGuest,
  writeWish,
} from "../helpers/guest";

const ACKNOWLEDGE = "Rozumiem, że niepobranych plików nie da się odzyskać";
const DELETE = "Usuń wydarzenie na zawsze";
const DELETED = "Usunięto wydarzenie razem z jego plikami i wpisami.";

async function openDelete(page: Page, panel: string) {
  await page.goto(`${panel}/delete`);
  await page.waitForLoadState("networkidle");
}

const nameField = (page: Page) => page.getByLabel(/Przepisz nazwę wydarzenia/);
const exportStatus = (page: Page) =>
  page.getByRole("status", { name: "Stan eksportu" });

async function expectGone(page: Page, guestLink: string) {
  const token = guestLink.slice(-10);
  expect((await page.request.get(`/api/e/${token}/media`)).status()).toBe(404);
}

test("usunięcie przy otwartej karcie gościa z zaległym plikiem", async ({
  page,
  browser,
  browserName,
}, testInfo) => {
  test.slow();
  const { name, guestLink, panel } = await createPanelEvent(
    page,
    testInfo,
    "Do usunięcia",
  );
  // Gość z trwałym zapisem (WebKit), żeby plik poczekał w telefonie.
  const phone = await openStoringContext(
    browserName,
    browser,
    testInfo.project.use,
  );
  const guest = await phone.context.newPage();
  await uploadAsGuest(guest, guestLink, ["photo.jpg"], "Ania");
  await writeWish(guest, guestLink, "Sto lat");
  const [thumb] = await guest
    .getByRole("article")
    .locator("img")
    .evaluateAll((images) =>
      images.map((image) => image.getAttribute("src") ?? ""),
    );
  expect((await page.request.get(thumb)).status()).toBe(200);

  // Rejestracja kolejnego pliku czeka, aż wydarzenie zniknie.
  let release = () => {};
  const released = new Promise<void>((resolve) => (release = resolve));
  await guest.goto(`${guestLink}/upload`);
  await guest.waitForLoadState("networkidle");
  await guest.route(/\/uploads$/, async (route) => {
    await released;
    await route.continue();
  });
  await guest
    .getByLabel(/Wybierz zdjęcia i filmy|Dodaj więcej/)
    .setInputFiles(fixture("portrait.png"));
  await expect(
    guest.getByText(/pliki poczekają w tym telefonie/),
  ).toBeVisible();

  await openDelete(page, panel);
  await expect(page.getByText("W wydarzeniu: 2 pliki i 1 wpis.")).toBeVisible();
  await expect(exportStatus(page)).toContainText(
    "Brakuje w pobranych paczkach: 2 pliki.",
  );
  await expect(exportStatus(page)).toContainText("Spis wpisów");
  await expectNoSideScroll(page);

  const submit = page.getByRole("button", { name: DELETE });
  await nameField(page).fill("inna nazwa");
  await submit.click();
  await expect(page.getByText("Nazwa się nie zgadza.")).toBeVisible();
  await nameField(page).fill(name.toUpperCase());
  await submit.click();
  await expect(
    page.getByText("Nie mamy potwierdzonego kompletu."),
  ).toBeVisible();
  await page.getByLabel(ACKNOWLEDGE).check();
  await submit.click();

  await expect(page).toHaveURL(/\/admin\?deleted=1$/, { timeout: 30_000 });
  await expect(page.getByText(DELETED)).toBeVisible();
  await expect(page.getByRole("heading", { name })).toHaveCount(0);
  await expectGone(page, guestLink);
  expect((await page.request.get(thumb)).status()).toBe(404);
  const eventId = panel.split("/").pop();
  const listing = await page.request.get(
    `/api/admin/events/${eventId}/export/files`,
  );
  expect(listing.status()).toBe(404);
  // Strona panelu jest strumieniowana, więc 404 widać w treści, nie w statusie.
  await page.goto(panel);
  await expect(page.getByText("This page could not be found.")).toBeVisible();

  release();
  await expect(
    guest.getByRole("status", { name: "Zaległe pliki" }),
  ).toContainText(
    "Ten link już nie działa. Organizator mógł zmienić link albo usunąć wydarzenie. Jeśli dostaniesz nowy link albo kod QR, otwórz go, a wyślemy 1 plik.",
  );
  await guest.reload();
  await expect(
    guest.getByRole("heading", { name: "Ten link jest nieaktualny" }),
  ).toBeVisible();
  await phone.close();
});

test("przerwane usuwanie da się dokończyć", async ({ page }, testInfo) => {
  test.slow();
  const { name, guestLink, panel } = await createPanelEvent(
    page,
    testInfo,
    "Przerwane",
  );
  await uploadAsGuest(page, guestLink, ["photo.jpg"]);
  await openDelete(page, panel);

  // Pierwsza Server Action (start) przechodzi, porcje usuwania się zrywają.
  let actions = 0;
  await page.route("**/delete", async (route) => {
    const action = route.request().headers()["next-action"];
    if (action && ++actions > 1) return route.abort();
    await route.continue();
  });
  await nameField(page).fill(name);
  await page.getByLabel(ACKNOWLEDGE).check();
  await page.getByRole("button", { name: DELETE }).click();

  const interrupted = page.getByText("Usuwanie nie zostało dokończone.");
  await expect(interrupted).toBeVisible();
  await expect(
    page.getByText(/Nie udało się połączyć z serwerem/),
  ).toBeVisible();
  await expectGone(page, guestLink);

  // Pozostałe strony panelu prowadzą do dokończenia.
  await page.unroute("**/delete");
  for (const path of ["", "/export", "/settings"]) {
    await page.goto(`${panel}${path}`);
    await expect(page).toHaveURL(new RegExp(`${panel}/delete$`));
  }
  await page.goto("/admin");
  await page
    .getByRole("list", { name: "Lista wydarzeń" })
    .getByRole("listitem")
    .filter({ hasText: name })
    .getByRole("link", { name: "Dokończ usuwanie" })
    .click();
  await page.waitForLoadState("networkidle");
  await expect(interrupted).toBeVisible();
  await page.getByRole("button", { name: "Dokończ usuwanie" }).click();

  await expect(page).toHaveURL(/\/admin\?deleted=1$/, { timeout: 30_000 });
  await expect(page.getByRole("heading", { name })).toHaveCount(0);
});

test("po pobraniu paczek usunięcie nie wymaga potwierdzenia braków", async ({
  page,
}, testInfo) => {
  onlyOn(testInfo, "desktop");
  test.slow();
  await stubSavePicker(page);
  const { name, guestLink, panel } = await createPanelEvent(
    page,
    testInfo,
    "Komplet",
  );
  await uploadAsGuest(page, guestLink, ["photo.jpg"]);
  await page.goto(`${panel}/export`);
  await page.waitForLoadState("networkidle");
  await page.getByRole("button", { name: "Pobierz paczkę 1" }).click();
  await expect(page.getByText(/Wszystkie paczki pobrane/)).toBeVisible();

  await openDelete(page, panel);
  await expect(exportStatus(page)).toContainText(
    "Komplet: wszystko jest w pobranych paczkach.",
  );
  await expect(page.getByLabel(ACKNOWLEDGE)).toHaveCount(0);
  await nameField(page).fill(name);
  await page.getByRole("button", { name: DELETE }).click();
  await expect(page).toHaveURL(/\/admin\?deleted=1$/, { timeout: 30_000 });
  await expect
    .poll(() =>
      page.evaluate(() =>
        Object.keys(localStorage).filter((key) => key.startsWith("eg_export")),
      ),
    )
    .toEqual([]);
});

test("niedokończone nie liczy się do kompletu i można je odzyskać", async ({
  page,
}, testInfo) => {
  test.slow();
  const { guestLink, panel } = await createPanelEvent(
    page,
    testInfo,
    "Niedokończone",
  );
  const token = guestLink.slice(-10);
  const guestId = crypto.randomUUID();
  const wish = await page.request.post(`/api/e/${token}/wishes`, {
    data: {
      guestId,
      guestName: "Ania",
      body: "Sto lat",
      withAttachment: true,
    },
  });
  const { wishId } = (await wish.json()) as { wishId: string };
  // Załącznik dotarł w całości, ale nikt tego nie potwierdził.
  const upload = await registerUpload(
    page.request,
    token,
    guestId,
    await readFile(fixture("photo.jpg")),
    { wishId },
  );
  const put = await page.request.put(upload.original.url, {
    data: upload.bytes,
  });
  expect(put.ok()).toBe(true);

  await openDelete(page, panel);
  await expect(
    page.getByText("W wydarzeniu: 0 plików i 0 wpisów."),
  ).toBeVisible();
  await expect(exportStatus(page)).toHaveText(
    "Tego nie ma w eksporcie: 1 plik, 1 niedokończone życzenie.",
  );
  await expectNoSideScroll(page);
  const acknowledge = page.getByLabel(ACKNOWLEDGE);
  await acknowledge.check();

  await page.getByRole("button", { name: "Odzyskaj do akceptacji" }).click();
  await expect(
    page.getByText("Do akceptacji trafiły pliki: 0, wpisy: 1."),
  ).toBeVisible();
  await expect(exportStatus(page)).toContainText(
    "Brakuje w pobranych paczkach: 1 plik.",
  );
  await expect(exportStatus(page)).not.toContainText("Tego nie ma w eksporcie");
  await expect(page.getByText("W wydarzeniu: 1 plik i 1 wpis.")).toBeVisible();
  // Liczby się zmieniły, więc potwierdzenie trzeba zaznaczyć od nowa.
  await expect(acknowledge).not.toBeChecked();
});
