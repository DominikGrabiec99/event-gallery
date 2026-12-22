import path from "node:path";
import { expect, type Page } from "@playwright/test";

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
