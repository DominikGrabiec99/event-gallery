import type { Route } from "@playwright/test";
import { expect, test } from "../helpers/test";
import {
  ACCESS_LOGIN_REDIRECT,
  createEventViaForm,
  createPanelEvent,
  fillEventName,
  SESSION_EXPIRED,
  uniqueEventName,
} from "../helpers/admin-events";

test("admin tworzy wydarzenie i dostaje działający link z kodem QR", async ({
  page,
}, testInfo) => {
  const name = uniqueEventName(testInfo, "Urodziny Kuby");
  const guestLink = await createEventViaForm(page, {
    name,
    type: "Urodziny",
    date: "2028-06-17",
  });

  expect(guestLink).toMatch(/\/e\/urodziny-kuby-[a-z0-9-]+-[a-z0-9]{10}$/);
  await expect(page.getByText("Aktywne")).toBeVisible();
  await expect(page.getByText("Urodziny · 17 czerwca 2028")).toBeVisible();
  await expect(
    page.getByRole("img", { name: /Kod QR prowadzący do/ }),
  ).toBeVisible();
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Pobierz QR (PNG)" }).click();
  expect((await download).suggestedFilename()).toMatch(/\.png$/);

  await page.goto("/admin");
  await expect(page.getByRole("heading", { name })).toBeVisible();

  await page.goto(guestLink);
  await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
  await expect(page.getByLabel("Dodaj zdjęcia i filmy")).toBeAttached();
});

test("formularz pokazuje błąd przy zbyt krótkiej nazwie", async ({ page }) => {
  await page.goto("/admin/events/new");
  await fillEventName(page, "A");
  await page.getByRole("button", { name: "Utwórz i aktywuj" }).click();

  await expect(
    page.getByText("Nazwa musi mieć co najmniej 2 znaki."),
  ).toBeVisible();
  await expect(page).toHaveURL(/\/admin\/events\/new$/);
});

test("po błędzie walidacji formularz zachowuje wpisaną datę i typ", async ({
  page,
}, testInfo) => {
  await page.goto("/admin/events/new");
  await page.getByRole("radio", { name: "Chrzciny" }).click();
  await page.getByLabel(/^Data/).fill("2028-05-01");
  await page.getByRole("button", { name: "Utwórz i aktywuj" }).click();
  await expect(
    page.getByText("Nazwa musi mieć co najmniej 2 znaki."),
  ).toBeVisible();
  await expect(page.getByLabel(/^Data/)).toHaveValue("2028-05-01");

  const name = uniqueEventName(testInfo, "Chrzciny Zosi");
  await fillEventName(page, name);
  await page.getByRole("button", { name: "Utwórz i aktywuj" }).click();
  await expect(page).toHaveURL(/\/share$/);
  await expect(page.getByText("Chrzciny · 1 maja 2028")).toBeVisible();
});

test("podgląd linku aktualizuje się na żywo z nazwy", async ({ page }) => {
  await page.goto("/admin/events/new");
  await fillEventName(page, "Chrzciny Zosi");
  await expect(page.getByText(/\/e\/chrzciny-zosi-•{10}/)).toBeVisible();
});

test("szkic można aktywować, a nowy link unieważnia stary", async ({
  page,
}, testInfo) => {
  const name = uniqueEventName(testInfo, "Parapetówka");
  const oldLink = await createEventViaForm(page, { name, activate: false });
  await expect(page.getByText("Szkic", { exact: true })).toBeVisible();

  await page.getByRole("button", { name: "Aktywuj wydarzenie" }).click();
  await expect(page.getByText("Aktywne", { exact: true })).toBeVisible();

  await page.getByRole("button", { name: "Wygeneruj nowy link" }).click();
  await expect(page.getByRole("alertdialog")).toContainText(
    "przestaną działać",
  );
  await page.getByRole("button", { name: "Tak, nowy link" }).click();
  await expect(page.getByTestId("guest-link")).not.toHaveText(oldLink);

  await page.goto(oldLink);
  await expect(
    page.getByRole("heading", { name: "Ten link jest nieaktualny" }),
  ).toBeVisible();
});

test("strona druku pokazuje karteczkę z kodem QR", async ({
  page,
}, testInfo) => {
  const name = uniqueEventName(testInfo, "Wesele");
  await createEventViaForm(page, { name, type: "Wesele" });

  await page.getByRole("link", { name: "Karteczki na stoły" }).click();
  await expect(page.getByRole("button", { name: "Drukuj" })).toBeVisible();
  await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
  await expect(page.getByRole("img", { name: /Kod QR/ })).toBeVisible();
});

test("nieznany link gościa pokazuje komunikat o nieaktualnym linku", async ({
  page,
}) => {
  await page.goto("/e/cokolwiek-zzzzzzzzzz");
  await expect(
    page.getByRole("heading", { name: "Ten link jest nieaktualny" }),
  ).toBeVisible();
});

test("błąd zapisu w panelu: wygasła sesja i brak internetu to różne komunikaty", async ({
  page,
  browserName,
}, testInfo) => {
  const { panel } = await createPanelEvent(page, testInfo, "Sesja zapisu");
  const actions = (route: Route) =>
    route.request().method() === "POST" ? route.abort() : route.fallback();
  const expired = page.getByRole("alert").filter({ hasText: SESSION_EXPIRED });

  await page.goto(`${panel}/settings`);
  await page.waitForLoadState("networkidle");
  await page.route("**/admin/**", actions);
  const save = page.getByRole("button", { name: "Zapisz ustawienia" });

  // Sesja ważna (albo nie da się sprawdzić): to kłopot z internetem.
  await save.click();
  await expect(
    page.getByRole("alert").filter({ hasText: "Sprawdź internet" }),
  ).toBeVisible();

  await page.route("**/api/admin/session", (route) =>
    // Playwright na WebKit nie umie podstawić przekierowania.
    route.fulfill(
      browserName === "webkit" ? { status: 401 } : ACCESS_LOGIN_REDIRECT,
    ),
  );
  await save.click();
  await expect(expired).toBeVisible();
  await expect(
    expired.getByRole("link", { name: "Zaloguj się w nowej karcie" }),
  ).toHaveAttribute("target", "_blank");

  await page.getByLabel(/Hasło dla gości/).fill("tajne hasło");
  await page.getByRole("button", { name: "Ustaw hasło" }).click();
  await expect(expired).toHaveCount(2);

  // Okno nowego linku zostaje otwarte z komunikatem.
  await page.unroute("**/admin/**", actions);
  await page.goto(`${panel}/share`);
  await page.waitForLoadState("networkidle");
  await page.route("**/admin/**", actions);
  await page.getByRole("button", { name: "Wygeneruj nowy link" }).click();
  await page.getByRole("button", { name: "Tak, nowy link" }).click();
  await expect(page.getByRole("alertdialog")).toContainText(SESSION_EXPIRED);

  // Formularz nowego wydarzenia zostaje wypełniony.
  await page.unroute("**/admin/**", actions);
  await page.goto("/admin/events/new");
  await fillEventName(page, "Po sesji");
  await page.route("**/admin/**", actions);
  await page.getByRole("button", { name: "Utwórz i aktywuj" }).click();
  await expect(expired).toBeVisible();
  await expect(page.getByLabel("Nazwa wyświetlana gościom")).toHaveValue(
    "Po sesji",
  );
});
