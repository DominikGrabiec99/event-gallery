import { expect, test } from "@playwright/test";
import { createEventViaForm, uniqueEventName } from "../helpers/admin-events";
import { createGallery, onlyOnPhones } from "../helpers/download";
import {
  finishUpload,
  registerUpload,
  tiles,
  uploadAsGuest,
} from "../helpers/guest";

test("gość przegląda galerię, filtruje, ogląda podgląd i usuwa własny plik", async ({
  page,
}, testInfo) => {
  const guestLink = await createEventViaForm(page, {
    name: uniqueEventName(testInfo, "Galeria"),
  });
  await uploadAsGuest(
    page,
    guestLink,
    ["photo.jpg", "portrait.png", "clip.mp4"],
    "Ania",
  );

  await page.getByRole("link", { name: "Zobacz galerię" }).click();
  await expect(page.getByRole("heading", { name: "Galeria" })).toBeVisible();
  await expect(tiles(page)).toHaveCount(3);

  await page.getByRole("tab", { name: "Filmy" }).click();
  await expect(tiles(page)).toHaveCount(1);
  await page.getByRole("tab", { name: "Moje" }).click();
  await expect(tiles(page)).toHaveCount(3);
  await page.getByRole("tab", { name: "Wszystkie" }).click();
  await expect(tiles(page)).toHaveCount(3);

  // Najnowszy pierwszy; podgląd ma autora, nawigację strzałkami i zamyka się Escape.
  await tiles(page).first().click();
  const viewer = page.getByRole("dialog");
  await expect(viewer).toBeVisible();
  await expect(viewer).toContainText("Dodano przez: Ania");
  await expect(viewer).toContainText("1 / 3");
  await expect(page).toHaveURL(/\?m=/);
  await page.keyboard.press("ArrowRight");
  await expect(viewer).toContainText("2 / 3");
  await viewer.getByRole("button", { name: "Następne" }).click();
  await expect(viewer).toContainText("3 / 3");
  await expect(viewer.getByRole("button", { name: "Następne" })).toBeDisabled();
  await page.keyboard.press("Escape");
  await expect(viewer).toBeHidden();
  await expect(page).not.toHaveURL(/\?m=/);

  // Usunięcie własnego pliku.
  await tiles(page).first().click();
  await viewer.getByRole("button", { name: "Usuń" }).click();
  await page.getByRole("button", { name: "Usuń plik" }).click();
  await expect(viewer).toContainText("1 / 2");
  await page.keyboard.press("Escape");
  await expect(tiles(page)).toHaveCount(2);
});

test("inny gość widzi pliki (także nowe, bez odświeżania), ale nie może ich usunąć", async ({
  page,
  browser,
}, testInfo) => {
  const guestLink = await createEventViaForm(page, {
    name: uniqueEventName(testInfo, "Dwóch gości"),
  });
  await uploadAsGuest(page, guestLink, ["photo.jpg"], "Ania");

  const otherContext = await browser.newContext({ ...testInfo.project.use });
  const other = await otherContext.newPage();
  await other.goto(`${guestLink}/gallery`);
  await expect(tiles(other)).toHaveCount(1);

  await other.getByRole("tab", { name: "Moje" }).click();
  await expect(other.getByText("Nie masz jeszcze swoich plików")).toBeVisible();
  await other.getByRole("tab", { name: "Wszystkie" }).click();
  await tiles(other).first().click();
  await expect(other.getByRole("dialog")).toContainText("Dodano przez: Ania");
  await expect(
    other.getByRole("dialog").getByRole("button", { name: "Usuń" }),
  ).toHaveCount(0);
  await other.keyboard.press("Escape");

  // Nowy plik pierwszego gościa pojawia się u drugiego po odświeżeniu w tle (co 15 s).
  await uploadAsGuest(page, guestLink, ["portrait.png"]);
  await expect(tiles(other)).toHaveCount(2, { timeout: 25_000 });
  await otherContext.close();
});

test("pusta galeria zachęca do dodania pierwszych zdjęć", async ({
  page,
}, testInfo) => {
  const guestLink = await createEventViaForm(page, {
    name: uniqueEventName(testInfo, "Pusta"),
  });
  await page.goto(guestLink);
  await page.getByRole("link", { name: "Galeria" }).click();
  await expect(page.getByText("Nikt jeszcze nie dodał zdjęć")).toBeVisible();
  // Odświeżanie w tle (co 15 s) nie zamienia pustego stanu na skeleton.
  await page.waitForLoadState("networkidle");
  const polled = await page.waitForResponse(/\/api\/e\/\w+\/media/, {
    timeout: 25_000,
  });
  await polled.finished();
  await expect(page.getByText("Nikt jeszcze nie dodał zdjęć")).toBeVisible();
  await expect(page.getByLabel("Ładowanie galerii")).toHaveCount(0);
  await expect(
    page.getByRole("main").getByRole("link", { name: "Dodaj zdjęcia i filmy" }),
  ).toBeVisible();
});

test(
  "API galerii waliduje parametry i nie pozwala usuwać cudzych plików",
  { tag: "@api" },
  async ({ page, request }, testInfo) => {
    const guestLink = await createEventViaForm(page, {
      name: uniqueEventName(testInfo, "API galerii"),
    });
    await uploadAsGuest(page, guestLink, ["photo.jpg"]);
    const token = guestLink.slice(-10);

    const mineWithoutGuest = await request.get(
      `/api/e/${token}/media?filter=mine`,
    );
    expect(mineWithoutGuest.status()).toBe(400);

    const list = await request.get(`/api/e/${token}/media`);
    expect(list.ok()).toBe(true);
    const { items } = await list.json();
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ kind: "photo", mine: false });

    const foreign = await request.delete(
      `/api/e/${token}/media/${items[0].id}`,
      {
        data: { guestId: "7c9e6679-7425-40de-944b-e07fc1f90ae7" },
      },
    );
    expect(foreign.status()).toBe(404);
  },
);

test("plik zarejestrowany wcześniej, a wysłany później, też pojawia się po odświeżeniu w tle", async ({
  page,
  request,
}, testInfo) => {
  const guestLink = await createEventViaForm(page, {
    name: uniqueEventName(testInfo, "Kolejność"),
  });
  const token = guestLink.slice(-10);
  const guestId = "5d3c1f0e-8b7a-4c6d-9e2f-1a2b3c4d5e6f";
  const bytes = Buffer.from("plik-testowy");
  const register = () => registerUpload(request, token, guestId, bytes);

  // „Długi film”: zarejestrowany pierwszy, ale skończy się po drugim pliku.
  const slow = await register();
  const fast = await register();
  await finishUpload(request, fast);

  await page.goto(`${guestLink}/gallery`);
  await expect(tiles(page)).toHaveCount(1);

  await finishUpload(request, slow);
  await expect(tiles(page)).toHaveCount(2, { timeout: 25_000 });
});

test("przesuwanie palcem w podglądzie przełącza pliki", async ({
  page,
}, testInfo) => {
  onlyOnPhones(testInfo);
  const guestLink = await createGallery(page, testInfo, "Palec", [
    "photo.jpg",
    "portrait.png",
  ]);
  await page.goto(`${guestLink}/gallery`);
  await tiles(page).first().click();
  const viewer = page.getByRole("dialog");
  await expect(viewer).toContainText("1 / 2");

  const picture = viewer.getByRole("img", { name: /^Zdjęcie/ });
  /** Gest jednym palcem: dotknięcie i puszczenie w innym miejscu. */
  async function swipe(from: number, to: number) {
    const finger = { pointerType: "touch", isPrimary: true, clientY: 300 };
    await picture.dispatchEvent("pointerdown", { ...finger, clientX: from });
    await picture.dispatchEvent("pointerup", { ...finger, clientX: to });
  }

  await swipe(300, 60);
  await expect(viewer).toContainText("2 / 2");
  // Za krótki ruch to stuknięcie, nie przesunięcie.
  await swipe(60, 90);
  await expect(viewer).toContainText("2 / 2");
  await swipe(60, 300);
  await expect(viewer).toContainText("1 / 2");
});
