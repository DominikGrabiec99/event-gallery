import { readFile } from "node:fs/promises";
import {
  expect,
  test,
  type APIRequestContext,
  type Page,
  type TestInfo,
} from "@playwright/test";
import {
  createPanelEvent,
  openLimits,
  saveSettings,
} from "../helpers/admin-events";
import { onlyOn } from "../helpers/download";
import { addWish, beforeScripts, fixture, openGuest } from "../helpers/guest";
import { readPdfPages } from "../helpers/pdf";

const PRINT = "Drukuj / zapisz jako PDF";
const NOT_READY = /Księga nie jest jeszcze gotowa do druku/;
const ORIGINALS = /\/api\/dev-storage\/.*\/originals\//;

const printButton = (page: Page) => page.getByRole("button", { name: PRINT });
const entry = (page: Page, name: string) =>
  page.getByRole("article", { name: `Wpis: ${name}` });
const titlePage = (page: Page) =>
  page.getByRole("region", { name: "Strona tytułowa" });

async function bookEvent(page: Page, testInfo: TestInfo, base: string) {
  const event = await createPanelEvent(page, testInfo, base);
  return {
    ...event,
    token: event.guestLink.slice(-10),
    book: `${event.panel}/guestbook/print`,
  };
}

const photo = async () => ({ bytes: await readFile(fixture("photo.jpg")) });
const video = async () => ({
  bytes: await readFile(fixture("clip.mp4")),
  mime: "video/mp4",
  thumb: await readFile(fixture("photo.jpg")),
});

async function addVideoWish(
  request: APIRequestContext,
  token: string,
  body: string,
) {
  return addWish(request, token, {
    body,
    guestName: "Kuba",
    file: await video(),
  });
}

test("strona wpisu: film od razu, hasło wraca pod ten adres, ukryty znika", async ({
  page,
  browser,
  request,
}, testInfo) => {
  const { guestLink, panel, token } = await bookEvent(page, testInfo, "Wpis");
  const wishId = await addVideoWish(request, token, "Życzenia na filmie");
  const path = `${guestLink}/wishes/${wishId}`;

  const guest = await openGuest(browser, testInfo, path);
  const card = guest.getByRole("article");
  await expect(card).toContainText("Życzenia na filmie");
  const player = card.locator("video");
  await expect(player).toBeVisible();
  await expect(player).toHaveJSProperty("autoplay", false);
  await expect(player).toHaveJSProperty("paused", true);
  await expect(card.getByRole("button", { name: "Edytuj" })).toHaveCount(0);
  await expect(
    guest.getByRole("link", { name: "Zobacz całą księgę" }),
  ).toBeVisible();

  await saveSettings(page, panel, async () => {});
  await page.getByLabel(/Hasło dla gości/).fill("sekret-123");
  await page.getByRole("button", { name: "Ustaw hasło" }).click();
  await expect(page.getByText("Zapisano hasło.")).toBeVisible();

  const locked = await openGuest(browser, testInfo, path);
  const field = locked.getByLabel("Hasło", { exact: true });
  await expect(field).toBeVisible();
  await expect(locked.getByText("Życzenia na filmie")).toHaveCount(0);
  expect(await locked.content()).not.toContain("Życzenia na filmie");
  await locked.waitForLoadState("networkidle");
  await field.fill("sekret-123");
  await locked.getByRole("button", { name: "Wejdź" }).click();
  await expect(locked.getByRole("article")).toContainText("Życzenia na filmie");
  expect(locked.url()).toBe(path);

  await page.goto(`${panel}/moderation?type=wishes&status=visible`);
  await page.waitForLoadState("networkidle");
  await page.getByRole("button", { name: "Ukryj" }).click();
  await expect(page.getByText("Ukryto wpis.")).toBeVisible();

  const response = await locked.reload();
  expect(response?.status()).toBe(404);
  await expect(
    locked.getByRole("heading", { name: "Nie ma tego wpisu" }),
  ).toBeVisible();
  await expect(
    locked.getByRole("link", { name: "Zobacz księgę gości" }),
  ).toBeVisible();
  await guest.context().close();
  await locked.context().close();
});

test("pusta księga prowadzi do moderacji; wejście z eksportu", async ({
  page,
}, testInfo) => {
  const { panel } = await bookEvent(page, testInfo, "Pusta");
  await page.goto(`${panel}/export`);
  await page.getByRole("link", { name: "Księga gości do druku" }).click();
  await expect(page.getByText("Brak widocznych wpisów")).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Przejdź do moderacji" }),
  ).toBeVisible();
  await expect(printButton(page)).toHaveCount(0);
});

test("druk dopiero po wczytaniu zdjęć; wcześniej wydruk tylko o tym informuje", async ({
  page,
  request,
}, testInfo) => {
  const { token, book } = await bookEvent(page, testInfo, "Gotowość");
  await addWish(request, token, { body: "Ze zdjęciem", file: await photo() });

  let release = () => {};
  const released = new Promise<void>((resolve) => (release = resolve));
  await page.route(ORIGINALS, async (route) => {
    await released;
    await route.continue();
  });
  await page.goto(book);
  await expect(page.getByText("Przygotowano 0 z 1 zdjęcia")).toBeVisible();
  await expect(printButton(page)).toBeDisabled();

  await page.emulateMedia({ media: "print" });
  await expect(page.getByText(NOT_READY)).toBeVisible();
  await expect(titlePage(page)).toBeHidden();
  await page.emulateMedia({ media: "screen" });

  release();
  await expect(printButton(page)).toBeEnabled();
  const picture = entry(page, "Ania").getByRole("img", {
    name: "Zdjęcie od Ania",
  });
  await expect(picture).toHaveAttribute("src", /^blob:/);
  await page.emulateMedia({ media: "print" });
  await expect(page.getByText(NOT_READY)).toBeHidden();
  await expect(titlePage(page)).toBeVisible();
  await expect(printButton(page)).toBeHidden();
});

test("nieudane zdjęcie: ponowienie na świeżych linkach albo świadomy druk z ramką", async ({
  page,
  request,
}, testInfo) => {
  const { token, book } = await bookEvent(page, testInfo, "Błąd");
  await addWish(request, token, {
    body: "Dobre",
    guestName: "Ola",
    file: await photo(),
  });
  await addWish(request, token, {
    body: "Zepsute",
    guestName: "Jan",
    file: await photo(),
  });
  await page.addInitScript(() => {
    window.print = () => {
      document.body.dataset.printed = "tak";
    };
  });

  // Pada jedno zdjęcie: zawsze ten sam adres (z ponowieniami).
  let broken: string | undefined;
  await page.route(ORIGINALS, (route) => {
    broken ??= route.request().url();
    return route.request().url() === broken ? route.abort() : route.continue();
  });
  await page.goto(book);
  await expect(page.getByText("Nie udało się wczytać 1 zdjęcia.")).toBeVisible({
    timeout: 20_000,
  });
  await expect(printButton(page)).toBeDisabled();

  await page.getByRole("button", { name: "Drukuj mimo to" }).click();
  await expect(page.locator("body")).toHaveAttribute("data-printed", "tak");
  await page.emulateMedia({ media: "print" });
  await expect(titlePage(page)).toBeVisible();
  await expect(page.getByText("Nie udało się wczytać zdjęcia.")).toBeVisible();
  await page.emulateMedia({ media: "screen" });

  await page.unroute(ORIGINALS);
  const fresh = page.waitForResponse(/\/guestbook\/photos$/);
  await page.getByRole("button", { name: "Spróbuj ponownie" }).click();
  expect((await fresh).ok()).toBe(true);
  await expect(printButton(page)).toBeEnabled();
  await expect(page.getByRole("img", { name: /^Zdjęcie od/ })).toHaveCount(2);
});

test("orientacja EXIF zostaje zachowana po pomniejszeniu", async ({
  page,
  request,
}, testInfo) => {
  const { token, book } = await bookEvent(page, testInfo, "EXIF");
  const landscape = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 200;
    canvas.height = 100;
    canvas.getContext("2d")!.fillRect(0, 0, 100, 100);
    return canvas.toDataURL("image/jpeg").split(",")[1];
  });
  const jpeg = Buffer.from(landscape, "base64");
  // Segment APP1 z jednym znacznikiem: Orientation = 6 (obrót o 90°).
  const exif = Buffer.from(
    "ffe1002245786966000049492a00080000000100120103000100000006000000" +
      "00000000",
    "hex",
  );
  const rotated = Buffer.concat([jpeg.subarray(0, 2), exif, jpeg.subarray(2)]);
  await addWish(request, token, { body: "Pion", file: { bytes: rotated } });

  await page.goto(book);
  await expect(printButton(page)).toBeEnabled();
  const picture = page.getByRole("img", { name: "Zdjęcie od Ania" });
  await expect(picture).toHaveJSProperty("naturalWidth", 100);
  await expect(picture).toHaveJSProperty("naturalHeight", 200);
});

test("kod QR z księgi otwiera film; ostrzeżenie o adresie lokalnym", async ({
  page,
  browser,
  request,
}, testInfo) => {
  const { guestLink, token, book } = await bookEvent(page, testInfo, "Kod");
  const wishId = await addVideoWish(request, token, "Film dla Was");
  await addWish(request, token, { body: "Sam tekst", guestName: "Ola" });

  await page.goto(book);
  await expect(printButton(page)).toBeEnabled();
  await expect(page.getByText(/To adres lokalny/)).toBeVisible();
  await expect(entry(page, "Ola").getByRole("img")).toHaveCount(0);
  const film = entry(page, "Kuba");
  await expect(film).toContainText("Zeskanuj, żeby obejrzeć film");
  const code = film.getByRole("img", { name: /^Kod QR prowadzący do / });
  const url = (await code.getAttribute("aria-label"))!.split(" do ")[1];
  expect(url).toBe(`${guestLink}/wishes/${wishId}`);
  // Telefon 360 px: bez przewijania w poziomie.
  await page.setViewportSize({ width: 360, height: 740 });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    ),
  ).toBeLessThanOrEqual(0);

  const guest = await openGuest(browser, testInfo, url);
  await expect(guest.getByRole("article")).toContainText("Film dla Was");
  await expect(guest.locator("video")).toBeVisible();
  await guest.context().close();
});

/** JPEG o zadanych wymiarach, narysowany w przeglądarce. */
async function makeJpeg(page: Page, width: number, height: number) {
  const data = await page.evaluate(
    ([w, h]) => {
      const canvas = document.createElement("canvas");
      canvas.width = w;
      canvas.height = h;
      const context = canvas.getContext("2d")!;
      context.fillStyle = "#789";
      context.fillRect(0, 0, w / 2, h);
      return canvas.toDataURL("image/jpeg").split(",")[1];
    },
    [width, height],
  );
  return Buffer.from(data, "base64");
}

test("strona wpisu przed wczytaniem skryptów: błąd filmu nie ginie", async ({
  page,
  request,
}, testInfo) => {
  const { guestLink, token } = await bookEvent(page, testInfo, "Wolny wpis");
  const wishId = await addVideoWish(request, token, "Film");
  await page.route(ORIGINALS, (route) => route.abort());

  await beforeScripts(page, `${guestLink}/wishes/${wishId}`, async () => {
    await expect(page.getByRole("article")).toContainText("Film");
    await expect(page.locator("video")).toHaveCount(0);
  });

  const card = page.getByRole("article");
  await expect(card).toContainText(
    "Nie udało się odtworzyć filmu. Spróbuj ponownie albo otwórz plik.",
    { timeout: 30_000 },
  );
  await expect(
    card.getByRole("button", { name: "Spróbuj ponownie" }),
  ).toBeVisible();
  await expect(card.getByRole("link", { name: "Otwórz plik" })).toHaveAttribute(
    "href",
    /\/originals\//,
  );
});

test("miniatura zamiast zdjęcia: nazwana po autorze, bez „kompletu”", async ({
  page,
  request,
}, testInfo) => {
  const { token, book } = await bookEvent(page, testInfo, "Miniatura");
  // Plik, którego przeglądarka nie zdekoduje (jak HEIC w Chrome).
  await addWish(request, token, {
    body: "Z telefonu",
    guestName: "Zenek",
    file: {
      bytes: Buffer.from("to nie jest obraz"),
      mime: "image/heic",
      thumb: await readFile(fixture("photo.jpg")),
    },
  });

  await page.goto(book);
  await expect(printButton(page)).toBeEnabled({ timeout: 30_000 });
  await expect(page.getByText(/Tylko mała miniatura.*Zenek/)).toBeVisible();
  await expect(page.getByText("Przygotowano 0 z 1 zdjęcia")).toBeVisible();
  await expect(page.getByText(/Wszystkie .* przygotowane/)).toHaveCount(0);
  const note = entry(page, "Zenek").getByText(/Słaba jakość/);
  await expect(note).toBeVisible();
  await page
    .getByRole("button", { name: "Spróbuj jeszcze raz w pełnej jakości" })
    .click();
  await expect(printButton(page)).toBeEnabled({ timeout: 30_000 });
  await expect(note).toBeVisible();
  await page.emulateMedia({ media: "print" });
  await expect(note).toBeHidden();
});

test("zmiana wpisów wykryta przy ponowieniu blokuje druk do odświeżenia", async ({
  page,
  request,
}, testInfo) => {
  const { token, book } = await bookEvent(page, testInfo, "Nieaktualna");
  await addWish(request, token, { body: "Pierwszy", file: await photo() });
  await page.route(ORIGINALS, (route) => route.abort());
  await page.goto(book);
  await expect(page.getByText(/^1 wpis, stan z godz\./)).toBeVisible();
  const retry = page.getByRole("button", { name: "Spróbuj ponownie" });
  await expect(retry).toBeVisible({ timeout: 20_000 });

  await addWish(request, token, { body: "Nowy", guestName: "Ola" });
  await page.unroute(ORIGINALS);
  await retry.click();
  await expect(page.getByText(/Wpisy zmieniły się/)).toBeVisible();
  await expect(printButton(page)).toBeDisabled();
  await expect(
    page.getByRole("button", { name: "Drukuj mimo to" }),
  ).toHaveCount(0);

  await page.getByRole("button", { name: "Odśwież stronę" }).click();
  await expect(printButton(page)).toBeEnabled();
  await expect(entry(page, "Ola")).toBeVisible();
});

test("wyłączona księga: ostrzeżenie, że kody QR nie zadziałają", async ({
  page,
  request,
}, testInfo) => {
  const { token, panel, book } = await bookEvent(page, testInfo, "Wyłączona");
  await addVideoWish(request, token, "Film");
  await page.goto(book);
  const warning = page.getByRole("alert").filter({ hasText: "wyłączona" });
  await expect(page.getByText(/Kody QR przy filmach/)).toBeVisible();
  await expect(warning).toHaveCount(0);

  await saveSettings(page, panel, () =>
    page.getByLabel("Księga gości włączona").uncheck(),
  );
  await page.goto(book);
  await expect(warning).toBeVisible();
  await expect(
    warning.getByRole("link", { name: "włącz księgę w ustawieniach" }),
  ).toHaveAttribute("href", `${panel}/settings`);
});

/** PDF tak, jak zapisuje go okno druku: A5 i żadnej pustej strony. */
async function printBook(page: Page, book: string) {
  await page.goto(book);
  await expect(printButton(page)).toBeEnabled({ timeout: 30_000 });
  const pages = readPdfPages(
    await page.pdf({ preferCSSPageSize: true, printBackground: true }),
  );
  for (const { widthPt, heightPt, blank } of pages) {
    expect(Math.abs(widthPt - 420)).toBeLessThan(1);
    expect(Math.abs(heightPt - 595)).toBeLessThan(1);
    expect(blank).toBe(false);
  }
  return pages.length;
}

test.describe("PDF", () => {
  test.beforeEach(({}, testInfo) => onlyOn(testInfo, "desktop"));

  test("jeden krótki wpis to tytuł i jedna strona; film tak samo", async ({
    page,
    request,
  }, testInfo) => {
    const short = await bookEvent(page, testInfo, "PDF krótki");
    await addWish(request, short.token, { body: "Sto lat!" });
    expect(await printBook(page, short.book)).toBe(2);

    const film = await bookEvent(page, testInfo, "PDF film");
    await addVideoWish(request, film.token, "Film");
    expect(await printBook(page, film.book)).toBe(2);
  });

  test("dwa krótkie wpisy ze zdjęciem na stronie: 4 wpisy to 3 strony", async ({
    page,
    request,
  }, testInfo) => {
    const { token, book } = await bookEvent(page, testInfo, "PDF zdjęcia");
    const sizes = [
      [4000, 3000],
      [3000, 4000],
      [4000, 3000],
      [3000, 4000],
    ];
    for (const [index, [width, height]] of sizes.entries()) {
      await addWish(request, token, {
        body: "Wszystkiego najlepszego! Dużo zdrowia i radości.",
        guestName: `Gość ${index + 1}`,
        file: { bytes: await makeJpeg(page, width, height) },
      });
    }
    expect(await printBook(page, book)).toBe(3);
    // Zdjęcia pomniejszone do rozmiaru w druku (124 × 65 mm, 300 dpi).
    await expect(entry(page, "Gość 1").getByRole("img")).toHaveJSProperty(
      "naturalHeight",
      768,
    );
  });

  test("karteczka na stół: jedna strona A6, także z długą nazwą i hasłem", async ({
    page,
  }, testInfo) => {
    const card = async (panel: string) => {
      await page.goto(`${panel}/print`);
      const pages = readPdfPages(
        await page.pdf({ preferCSSPageSize: true, printBackground: true }),
      );
      expect(pages).toHaveLength(1);
      expect(pages[0].blank).toBe(false);
      expect(Math.abs(pages[0].widthPt - 298)).toBeLessThan(1);
      expect(Math.abs(pages[0].heightPt - 420)).toBeLessThan(1);
    };
    const short = await bookEvent(page, testInfo, "A6");
    await card(short.panel);

    const { panel } = await bookEvent(page, testInfo, "A6 długa");
    await saveSettings(page, panel, async () => {
      await page
        .getByLabel("Nazwa wyświetlana gościom")
        .fill(
          "Wesele Aleksandry Wiśniewskiej i Maksymiliana Brzęczyszczykiewicza w Konstancinie",
        );
    });
    await page.getByLabel(/Hasło dla gości/).fill("sekret-123");
    await page.getByRole("button", { name: "Ustaw hasło" }).click();
    await expect(page.getByText("Zapisano hasło.")).toBeVisible();
    await card(panel);
  });

  test("40 wpisów", async ({ page, request }, testInfo) => {
    const { token, book } = await bookEvent(page, testInfo, "PDF czterdzieści");
    for (let index = 1; index <= 40; index++) {
      await addWish(request, token, {
        body: `Życzenia numer ${index}.\nDużo zdrowia i radości każdego dnia!`,
        guestName: `Gość ${index}`,
      });
    }
    const pages = await printBook(page, book);
    expect(pages).toBeGreaterThan(5);
    expect(pages).toBeLessThan(15);
  });

  test("wpis 2000 znaków ze zdjęciem dzieli się na strony", async ({
    page,
    request,
  }, testInfo) => {
    const { panel, token, book } = await bookEvent(page, testInfo, "PDF długi");
    await saveSettings(page, panel, async () => {
      await openLimits(page, "Limity dodawania");
      await page.getByLabel("Najdłuższy wpis (znaki)").fill("2000");
    });
    const body = `POCZĄTEK ${"Wszystkiego najlepszego na nowej drodze życia! "
      .repeat(45)
      .slice(0, 1984)} KONIEC`;
    expect(body).toHaveLength(2000);
    await addWish(request, token, { body, file: await photo() });
    const pages = await printBook(page, book);
    expect(pages).toBeGreaterThanOrEqual(3);
    expect(pages).toBeLessThanOrEqual(4);

    // Cały tekst jest w dokumencie i żadna ramka go nie przycina.
    await page.emulateMedia({ media: "print" });
    const text = entry(page, "Ania").getByText(/^POCZĄTEK/);
    await expect(text).toHaveText(body);
    const clipped = await text.evaluate((element) => {
      for (
        let node: Element | null = element;
        node && node !== document.body;
        node = node.parentElement
      ) {
        const { overflowY, webkitLineClamp } = getComputedStyle(node);
        if (overflowY !== "visible" || webkitLineClamp !== "none") return true;
      }
      return element.scrollHeight > element.clientHeight + 1;
    });
    expect(clipped).toBe(false);
  });
});
