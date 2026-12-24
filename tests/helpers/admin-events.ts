import { expect, type Page, type TestInfo } from "@playwright/test";
import { slugify } from "../../src/features/events/ref";

/** Unikalna nazwa wydarzenia per test i projekt (testy działają równolegle na wspólnej bazie). */
export function uniqueEventName(testInfo: TestInfo, base: string): string {
  return `${base} ${testInfo.project.name} ${Date.now().toString(36)}`;
}

/**
 * Wpisuje nazwę wydarzenia i czeka, aż podgląd linku ją pokaże. Wpisanie przed
 * hydratacją Reacta (wolny WebKit w CI) zostałoby nadpisane, więc ponawiamy.
 */
export async function fillEventName(page: Page, name: string): Promise<void> {
  // Czekamy na wczytanie skryptów strony (hydratacja); WebKit w CI bywa wolny.
  await page.waitForLoadState("networkidle");
  const input = page.getByLabel("Nazwa wyświetlana gościom");
  await expect(async () => {
    await input.fill(name);
    await expect(page.getByText(/Link dla gości:/)).toContainText(
      `/e/${slugify(name)}-`,
      {
        timeout: 1000,
      },
    );
  }).toPass({ timeout: 30_000 });
}

/** Tworzy wydarzenie przez formularz admina i zwraca link gościa ze strony udostępniania. */
export async function createEventViaForm(
  page: Page,
  options: {
    name: string;
    type?: string;
    date?: string;
    activate?: boolean;
    allowDownload?: boolean;
  },
): Promise<string> {
  await page.goto("/admin/events/new");
  await fillEventName(page, options.name);
  if (options.type) {
    await page.getByRole("radio", { name: options.type }).click();
  }
  if (options.date) {
    await page.getByLabel(/^Data/).fill(options.date);
  }
  if (options.allowDownload === false) {
    await page.getByLabel("Goście mogą pobierać pliki").uncheck();
  }
  await page
    .getByRole("button", {
      name: options.activate === false ? "Zapisz szkic" : "Utwórz i aktywuj",
    })
    .click();

  await expect(page).toHaveURL(/\/admin\/events\/[0-9a-f-]+\/share$/);
  await expect(
    page.getByRole("heading", { level: 1, name: options.name }),
  ).toBeVisible();
  const guestLink = await page.getByTestId("guest-link").textContent();
  if (!guestLink) throw new Error("Brak linku gościa na stronie udostępniania");
  return guestLink.trim();
}

/** Tworzy wydarzenie i zwraca link gościa oraz adres panelu. */
export async function createPanelEvent(
  page: Page,
  testInfo: TestInfo,
  base: string,
) {
  const name = uniqueEventName(testInfo, base);
  const guestLink = await createEventViaForm(page, { name });
  const panel = new URL(page.url()).pathname.replace(/\/share$/, "");
  return { name, guestLink, panel };
}

/** Zmienia ustawienia wydarzenia i czeka na potwierdzenie zapisu. */
export async function saveSettings(
  page: Page,
  panel: string,
  change: () => Promise<void>,
) {
  await page.goto(`${panel}/settings`);
  await page.waitForLoadState("networkidle");
  await change();
  await page.getByRole("button", { name: "Zapisz ustawienia" }).click();
  await expect(page.getByText("Zapisano ustawienia.")).toBeVisible();
}

/** Ustawia hasło wydarzenia na otwartej stronie ustawień. */
export async function setEventPassword(page: Page, password: string) {
  await page.getByLabel(/Hasło dla gości/).fill(password);
  await page.getByRole("button", { name: "Ustaw hasło" }).click();
  await expect(page.getByText("Zapisano hasło.")).toBeVisible();
}

/** Rozwija sekcję limitów w ustawieniach (domyślnie zwiniętą). */
export async function openLimits(
  page: Page,
  section: "Limity dodawania" | "Limity pobierania",
) {
  await page.locator("summary", { hasText: section }).click();
}

/** Tak Access odpowiada po wygaśnięciu sesji: logowanie na innej domenie. */
export const ACCESS_LOGIN_REDIRECT = {
  status: 302,
  headers: {
    location: "https://team.cloudflareaccess.com/cdn-cgi/access/login",
  },
};

export const SESSION_EXPIRED =
  "Sesja wygasła. Zaloguj się w nowej karcie i spróbuj ponownie.";
