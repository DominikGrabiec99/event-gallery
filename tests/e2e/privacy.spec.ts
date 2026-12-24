import { expect, test, type Page } from "@playwright/test";
import {
  createEventViaForm,
  saveSettings,
  uniqueEventName,
} from "../helpers/admin-events";
import {
  expectNoSideScroll,
  openGuest,
  uploadAsGuest,
  writeWish,
} from "../helpers/guest";

const PASSWORD = "tajne-haslo-1";
const CONTACT = "organizator@example.com";
const AUTHOR = "Zbyszek";
const GUEST_PAGES = [
  "",
  "/upload",
  "/gallery",
  "/wishes",
  "/wishes/new",
  "/privacy",
];

const privacyLink = (page: Page) =>
  page.getByRole("link", { name: "Twoje zdjęcia i dane" });
const privacyHeading = (page: Page) =>
  page.getByRole("heading", { level: 1, name: "Twoje zdjęcia i dane" });
const panelPath = (page: Page) =>
  new URL(page.url()).pathname.replace(/\/share$/, "");

test("prywatność: przed hasłem bez kontaktu i daty, po nim z kontaktem", async ({
  page,
  browser,
  playwright,
  baseURL,
}, testInfo) => {
  test.slow();
  const name = uniqueEventName(testInfo, "Prywatność");
  const guestLink = await createEventViaForm(page, {
    name,
    date: "2031-03-14",
  });
  const panel = panelPath(page);
  const author = await openGuest(browser, testInfo, guestLink);
  await uploadAsGuest(author, guestLink, ["photo.jpg"], AUTHOR);
  await writeWish(author, guestLink, "Sto lat młodej parze");
  await saveSettings(page, panel, async () => {
    await page.getByLabel("Ile miesięcy po wydarzeniu").fill("3");
    await page.getByLabel(/Kontakt dla gości/).fill(CONTACT);
  });
  await page.getByLabel(/Hasło dla gości/).fill(PASSWORD);
  await page.getByRole("button", { name: "Ustaw hasło" }).click();
  await expect(page.getByText("Zapisano hasło.")).toBeVisible();

  // HTML i RSC bez ciasteczka: nic ponad to, co pokazuje ekran hasła.
  const stranger = await playwright.request.newContext({ baseURL });
  for (const path of GUEST_PAGES) {
    for (const headers of [{}, { RSC: "1" }] as Record<string, string>[]) {
      const response = await stranger.get(`${guestLink}${path}`, { headers });
      const body = await response.text();
      expect(body, path).toContain(name);
      for (const secret of [
        CONTACT,
        "2031-03-14",
        "14 marca 2031",
        "pbkdf2",
        "/api/dev-storage",
        AUTHOR,
        "Sto lat młodej parze",
      ]) {
        expect(body, `${path} ${secret}`).not.toContain(secret);
      }
    }
  }
  await stranger.dispose();

  const guest = await openGuest(browser, testInfo, guestLink);
  await guest.waitForLoadState("networkidle");
  await privacyLink(guest).click();
  await expect(privacyHeading(guest)).toBeVisible();
  await expect(
    guest.getByText("trzymać pliki przez 3 miesiące po wydarzeniu"),
  ).toBeVisible();
  await expect(
    guest.getByText("zobaczysz go tu po wpisaniu hasła"),
  ).toBeVisible();
  await expect(guest.getByRole("link", { name: CONTACT })).toHaveCount(0);
  await expectNoSideScroll(guest);

  await guest.getByRole("link", { name: "Wróć" }).click();
  await guest.getByLabel("Hasło", { exact: true }).fill(PASSWORD);
  await guest.getByRole("button", { name: "Wejdź" }).click();
  await expect(
    guest.getByRole("link", { name: "Galeria", exact: true }),
  ).toBeVisible();
  for (const path of ["/upload", "/wishes/new", ""]) {
    await guest.goto(`${guestLink}${path}`);
    await expect(privacyLink(guest)).toBeVisible();
    const box = await privacyLink(guest).boundingBox();
    expect(box!.height).toBeGreaterThanOrEqual(44);
  }
  await privacyLink(guest).click();
  await expect(guest.getByRole("link", { name: CONTACT })).toHaveAttribute(
    "href",
    `mailto:${CONTACT}`,
  );
});

test("ustawienia i przypomnienia po planowanym terminie", async ({
  page,
}, testInfo) => {
  const name = uniqueEventName(testInfo, "Po terminie");
  await createEventViaForm(page, { name, date: "2020-01-31" });
  const panel = panelPath(page);

  await page.getByRole("link", { name: "Dodaj kontakt dla gości" }).click();
  await expect(page).toHaveURL(/\/settings$/);
  await page.waitForLoadState("networkidle");
  const months = page.getByLabel("Ile miesięcy po wydarzeniu");
  await expect(months).toHaveValue("6");
  await months.fill("1");
  await expect(
    page.getByText("Planowany koniec: 29 lutego 2020."),
  ).toBeVisible();
  const contact = page.getByLabel(/Kontakt dla gości/);
  await contact.fill("12345");
  const save = page.getByRole("button", { name: "Zapisz ustawienia" });
  await save.click();
  await expect(
    page.getByText("Podaj adres e-mail albo numer telefonu"),
  ).toBeVisible();
  await contact.fill("600 100 200");
  await save.click();
  await expect(page.getByText("Zapisano ustawienia.")).toBeVisible();
  await expectNoSideScroll(page);

  await page.goto(`${panel}/share`);
  await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Dodaj kontakt dla gości" }),
  ).toHaveCount(0);

  const reminder = /Planowany czas trzymania plików minął \(29 lutego 2020\)/;
  await page.goto(panel);
  await expect(page.getByText(reminder)).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Usuń wydarzenie" }),
  ).toBeVisible();
  await expectNoSideScroll(page);

  await page.goto("/admin");
  const card = page
    .getByRole("list", { name: "Lista wydarzeń" })
    .getByRole("listitem")
    .filter({ hasText: name });
  await expect(card.getByText(reminder)).toBeVisible();
  await card.getByRole("link", { name: "Eksport" }).click();
  await expect(page).toHaveURL(/\/export$/);
});
