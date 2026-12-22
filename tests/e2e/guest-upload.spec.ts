import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { createEventViaForm, uniqueEventName } from "../helpers/admin-events";

const fixture = (name: string) => path.join(__dirname, "..", "fixtures", name);

async function openNewEvent(
  page: Page,
  name: string,
  activate = true,
): Promise<string> {
  const guestLink = await createEventViaForm(page, {
    name,
    type: "Wesele",
    activate,
  });
  await page.goto(guestLink);
  await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
  return guestLink;
}

const list = (page: Page) => page.getByRole("list", { name: "Wysyłane pliki" });
const row = (page: Page, fileName: string) =>
  list(page).getByRole("listitem").filter({ hasText: fileName });

test("gość wybiera pliki na starcie i widzi, jak się wysyłają", async ({
  page,
}, testInfo) => {
  await openNewEvent(page, uniqueEventName(testInfo, "Wesele Ani"));
  await expect(page.getByText("Galeria weselna")).toBeVisible();

  await page.getByLabel(/Jak masz na imię/).fill("Ania");
  await page
    .getByLabel("Dodaj zdjęcia i filmy")
    .setInputFiles([
      fixture("photo.jpg"),
      fixture("portrait.png"),
      fixture("clip.mp4"),
      fixture("notes.txt"),
    ]);

  await expect(page).toHaveURL(/\/upload$/);
  await expect(page.getByRole("heading", { name: "Wysyłanie" })).toBeVisible();
  for (const fileName of ["photo.jpg", "portrait.png", "clip.mp4"]) {
    await expect(row(page, fileName)).toContainText("Wysłano", {
      timeout: 20_000,
    });
  }
  await expect(row(page, "notes.txt")).toContainText(
    "format nie jest obsługiwany",
  );
  await expect(page.getByText("Wysłano wszystko (3)")).toBeVisible();

  // Odrzucony plik można usunąć z listy.
  await page.getByRole("button", { name: "Usuń notes.txt z listy" }).click();
  await expect(row(page, "notes.txt")).toHaveCount(0);

  // Imię zostaje zapamiętane, a ekran startowy pokazuje stan wysyłki.
  await page.getByRole("link", { name: "Wróć" }).click();
  await expect(page.getByLabel(/Jak masz na imię/)).toHaveValue("Ania");
  await page.getByRole("link", { name: "Wysłane pliki: 3 z 3" }).click();
  await expect(page).toHaveURL(/\/upload$/);
});

test("bez internetu pliki czekają i wysyłają się po powrocie sieci", async ({
  page,
  context,
}, testInfo) => {
  const guestLink = await openNewEvent(
    page,
    uniqueEventName(testInfo, "Offline"),
  );
  await page.goto(`${guestLink}/upload`);
  await expect(page.getByText("Nie wybrano jeszcze plików")).toBeVisible();

  await context.setOffline(true);
  await page
    .getByLabel("Wybierz zdjęcia i filmy")
    .setInputFiles(fixture("photo.jpg"));
  await expect(row(page, "photo.jpg")).toContainText("Czeka na internet");

  await context.setOffline(false);
  await expect(row(page, "photo.jpg")).toContainText("Wysłano", {
    timeout: 20_000,
  });
});

test("za długi film zostaje odrzucony przed wysłaniem", async ({
  page,
}, testInfo) => {
  const guestLink = await openNewEvent(
    page,
    uniqueEventName(testInfo, "Długi film"),
  );
  const canReadMp4 = await page.evaluate(
    () =>
      document
        .createElement("video")
        .canPlayType('video/mp4; codecs="avc1.42E01E"') !== "",
  );
  test.skip(
    !canReadMp4,
    "Przeglądarka testowa nie dekoduje H.264, więc nie zna długości filmu",
  );

  await page.goto(`${guestLink}/upload`);
  await page
    .getByLabel("Wybierz zdjęcia i filmy")
    .setInputFiles(fixture("too-long.mp4"));
  await expect(row(page, "too-long.mp4")).toContainText(
    "Film jest za długi (maks. 60 s).",
    {
      timeout: 20_000,
    },
  );
});

test("w szkicu wydarzenia gość nie może dodawać plików", async ({
  page,
}, testInfo) => {
  await openNewEvent(page, uniqueEventName(testInfo, "Szkic"), false);
  await expect(
    page.getByText(/Organizator jeszcze przygotowuje galerię/),
  ).toBeVisible();
  await expect(page.getByLabel("Dodaj zdjęcia i filmy")).toHaveCount(0);
});

test("API odrzuca wysyłkę do nieaktywnego wydarzenia i błędne dane", async ({
  page,
  request,
}, testInfo) => {
  const draftLink = await createEventViaForm(page, {
    name: uniqueEventName(testInfo, "API szkic"),
    activate: false,
  });
  const draftToken = draftLink.slice(-10);
  const body = {
    mime: "image/jpeg",
    sizeBytes: 100,
    guestId: "7c9e6679-7425-40de-944b-e07fc1f90ae7",
  };

  const closed = await request.post(`/api/e/${draftToken}/uploads`, {
    data: body,
  });
  expect(closed.status()).toBe(403);
  expect((await closed.json()).error.code).toBe("UPLOAD_CLOSED");

  const activeLink = await createEventViaForm(page, {
    name: uniqueEventName(testInfo, "API"),
  });
  const token = activeLink.slice(-10);
  const invalid = await request.post(`/api/e/${token}/uploads`, {
    data: { ...body, mime: "image/gif" },
  });
  expect(invalid.status()).toBe(400);
  expect((await invalid.json()).error).toMatchObject({
    code: "VALIDATION_ERROR",
    field: "mime",
  });

  const unknown = await request.post(`/api/e/zzzzzzzzzz/uploads`, {
    data: body,
  });
  expect(unknown.status()).toBe(404);

  // Potwierdzenie bez wysłanego pliku jest odrzucane.
  const created = await request.post(`/api/e/${token}/uploads`, { data: body });
  expect(created.status()).toBe(201);
  const { mediaId } = await created.json();
  const incomplete = await request.post(
    `/api/e/${token}/uploads/${mediaId}/complete`,
    {
      data: { guestId: body.guestId },
    },
  );
  expect(incomplete.status()).toBe(409);
  expect((await incomplete.json()).error.code).toBe("UPLOAD_INCOMPLETE");
});
