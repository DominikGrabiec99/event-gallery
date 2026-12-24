import { type Page } from "@playwright/test";
import { expect, test } from "../helpers/test";
import { createEventViaForm, uniqueEventName } from "../helpers/admin-events";
import { fixture } from "../helpers/guest";

const wishCards = (page: Page) =>
  page
    .getByRole("list", { name: "Wpisy w księdze gości" })
    .getByRole("article");

async function openGuestbook(page: Page, guestLink: string) {
  await page.goto(guestLink);
  await page.getByRole("link", { name: "Księga gości" }).click();
  await expect(
    page.getByRole("heading", { name: "Księga gości" }),
  ).toBeVisible();
}

async function writeWish(
  page: Page,
  name: string,
  body: string,
  attachment?: string,
) {
  await page.getByRole("link", { name: "Wpisz życzenia" }).click();
  await expect(
    page.getByRole("heading", { name: "Twoje życzenia" }),
  ).toBeVisible();
  await page.waitForLoadState("networkidle");
  await page.getByLabel("Podpis").fill(name);
  await page.getByLabel("Życzenia").fill(body);
  if (attachment) {
    await page
      .getByLabel("Dodaj zdjęcie lub film")
      .setInputFiles(fixture(attachment));
    await expect(page.getByText(attachment)).toBeVisible();
  }
  await page.getByRole("button", { name: "Dodaj wpis" }).click();
  await expect(page).toHaveURL(/\/wishes$/);
}

test("gość dodaje, poprawia i usuwa wpis tekstowy", async ({
  page,
}, testInfo) => {
  const guestLink = await createEventViaForm(page, {
    name: uniqueEventName(testInfo, "Księga"),
  });
  await openGuestbook(page, guestLink);
  await expect(page.getByText("Nikt jeszcze nie wpisał życzeń")).toBeVisible();

  // Walidacja: brak podpisu i treści.
  await page.getByRole("link", { name: "Wpisz życzenia" }).click();
  await page.waitForLoadState("networkidle");
  await page.getByRole("button", { name: "Dodaj wpis" }).click();
  await expect(page.getByText(/Podpisz się/)).toBeVisible();
  await expect(page.getByText("Napisz kilka słów życzeń.")).toBeVisible();
  await page.getByRole("link", { name: "Wróć" }).click();

  await writeWish(page, "Ania", "Wszystkiego najlepszego!\nDużo miłości.");
  const card = wishCards(page).first();
  await expect(card).toContainText("Ania");
  await expect(card).toContainText("Dużo miłości.");
  await expect(card).toContainText(/zmiany jeszcze przez 1[45] min/);

  await card.getByRole("button", { name: "Edytuj" }).click();
  await page.getByLabel("Treść wpisu").fill("Sto lat dla Pary Młodej!");
  await page.getByRole("button", { name: "Zapisz" }).click();
  await expect(card).toContainText("Sto lat dla Pary Młodej!");
  await expect(card).toContainText("edytowano");

  await card.getByRole("button", { name: "Usuń" }).click();
  await page.getByRole("button", { name: "Usuń wpis" }).click();
  await expect(page.getByText("Nikt jeszcze nie wpisał życzeń")).toBeVisible();
});

test("wpis ze zdjęciem: załącznik jest w księdze, ale nie w galerii", async ({
  page,
}, testInfo) => {
  const guestLink = await createEventViaForm(page, {
    name: uniqueEventName(testInfo, "Załącznik"),
  });
  await openGuestbook(page, guestLink);
  await writeWish(page, "Kuba", "Zdjęcie z życzeniami", "photo.jpg");

  const card = wishCards(page).first();
  await expect(card).toContainText("Zdjęcie z życzeniami", { timeout: 30_000 });
  await card.getByRole("button", { name: "Pokaż zdjęcie" }).click();
  const viewer = page.getByRole("dialog");
  await expect(viewer.getByRole("img", { name: /Zdjęcie/ })).toBeVisible();
  await expect(viewer.getByRole("button", { name: "Usuń" })).toHaveCount(0);
  await page.keyboard.press("Escape");

  await page.goto(`${guestLink}/gallery`);
  await expect(page.getByText("Nikt jeszcze nie dodał zdjęć")).toBeVisible();
});

test("za długi film w załączniku: wpis można opublikować bez niego", async ({
  page,
}, testInfo) => {
  const guestLink = await createEventViaForm(page, {
    name: uniqueEventName(testInfo, "Za długi"),
  });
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

  await openGuestbook(page, guestLink);
  await writeWish(page, "Marta", "Życzenia z filmem", "too-long.mp4");
  await expect(page.getByText("Film jest za długi (maks. 60 s).")).toBeVisible({
    timeout: 20_000,
  });
  await page.getByRole("button", { name: "Opublikuj bez załącznika" }).click();

  const card = wishCards(page).first();
  await expect(card).toContainText("Życzenia z filmem");
  await expect(card.getByRole("button", { name: /Odtwórz film/ })).toHaveCount(
    0,
  );
});

test("inny gość widzi wpis, ale nie może go zmienić", async ({
  page,
  browser,
}, testInfo) => {
  const guestLink = await createEventViaForm(page, {
    name: uniqueEventName(testInfo, "Dwie osoby"),
  });
  await openGuestbook(page, guestLink);
  await writeWish(page, "Ania", "Od Ani");
  await expect(wishCards(page)).toHaveCount(1);

  const otherContext = await browser.newContext({ ...testInfo.project.use });
  const other = await otherContext.newPage();
  await other.goto(`${guestLink}/wishes`);
  await expect(wishCards(other).first()).toContainText("Od Ani");
  await expect(
    wishCards(other).first().getByRole("button", { name: "Edytuj" }),
  ).toHaveCount(0);
  await otherContext.close();
});

test("API księgi: walidacja, cudze wpisy i załącznik do cudzego wpisu", async ({
  page,
  request,
}, testInfo) => {
  const guestLink = await createEventViaForm(page, {
    name: uniqueEventName(testInfo, "API księgi"),
  });
  const token = guestLink.slice(-10);
  const ania = "11111111-1111-4111-8111-111111111111";
  const intruz = "22222222-2222-4222-8222-222222222222";

  const invalid = await request.post(`/api/e/${token}/wishes`, {
    data: { guestId: ania, guestName: "", body: "x", withAttachment: false },
  });
  expect(invalid.status()).toBe(400);

  const draft = await request.post(`/api/e/${token}/wishes`, {
    data: {
      guestId: ania,
      guestName: "Ania",
      body: "Z filmem",
      withAttachment: true,
    },
  });
  expect(draft.status()).toBe(201);
  const { wishId, status } = await draft.json();
  expect(status).toBe("draft");

  // Szkic nie jest widoczny na liście, dopóki nie dotrze załącznik.
  const list = await request.get(`/api/e/${token}/wishes`);
  expect((await list.json()).items).toHaveLength(0);

  const foreignAttachment = await request.post(`/api/e/${token}/uploads`, {
    data: { mime: "image/jpeg", sizeBytes: 10, guestId: intruz, wishId },
  });
  expect(foreignAttachment.status()).toBe(404);

  const foreignEdit = await request.patch(`/api/e/${token}/wishes/${wishId}`, {
    data: { guestId: intruz, body: "Hakowanie" },
  });
  expect(foreignEdit.status()).toBe(404);

  // Ponowiona rejestracja załącznika (po nieudanej wysyłce) zastępuje poprzednią.
  for (let attempt = 0; attempt < 2; attempt++) {
    const upload = await request.post(`/api/e/${token}/uploads`, {
      data: { mime: "image/jpeg", sizeBytes: 10, guestId: ania, wishId },
    });
    expect(upload.ok()).toBe(true);
  }

  // Publikacja jest idempotentna.
  for (let attempt = 0; attempt < 2; attempt++) {
    const publish = await request.post(
      `/api/e/${token}/wishes/${wishId}/publish`,
      { data: { guestId: ania } },
    );
    expect(publish.status()).toBe(204);
  }
  const afterPublish = await request.get(`/api/e/${token}/wishes`);
  expect((await afterPublish.json()).items).toHaveLength(1);
});
