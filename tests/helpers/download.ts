import { readFile } from "node:fs/promises";
import { test, type Page, type TestInfo } from "@playwright/test";
import type { DownloadFile } from "@/lib/validation/download";
import { createEventViaForm, uniqueEventName } from "./admin-events";
import { uploadAsGuest } from "./guest";
import { listZipEntries } from "./zip";

const THREE_FILES = ["photo.jpg", "portrait.png", "clip.mp4"];

export function downloadFile(
  id: string,
  overrides: Partial<DownloadFile> = {},
): DownloadFile {
  return {
    id,
    filename: `${id}.jpg`,
    url: `/files/${id}`,
    mime: "image/jpeg",
    sizeBytes: 3,
    addedAt: Date.UTC(2028, 5, 17, 19, 0, 0),
    ...overrides,
  };
}

export const onlyOn = (testInfo: TestInfo, project: "desktop" | "pixel") =>
  test.skip(testInfo.project.name !== project, `Tylko ${project}`);

/** Telefony: Web Share działa i na iPhonie, i na Androidzie. */
export const onlyOnPhones = (testInfo: TestInfo) =>
  test.skip(testInfo.project.name === "desktop", "Tylko telefony");

/** Bez okna „Zapisz jako” — ZIP pobiera się jak zwykły plik. */
export async function removeSavePicker(page: Page) {
  await page.addInitScript(() => {
    Object.defineProperty(window, "showSaveFilePicker", { value: undefined });
  });
}

/** Okno „Zapisz jako” zastąpione plikiem w prywatnym systemie plików (OPFS). */
export async function stubSavePicker(page: Page) {
  await page.addInitScript(() => {
    Object.defineProperty(window, "showSaveFilePicker", {
      value: async ({ suggestedName }: { suggestedName: string }) => {
        const root = await navigator.storage.getDirectory();
        return root.getFileHandle(suggestedName, { create: true });
      },
    });
  });
}

/** Wydarzenie z plikami wysłanymi przez gościa „Ania”; zwraca jego link. */
export async function createGallery(
  page: Page,
  testInfo: TestInfo,
  name: string,
  files = THREE_FILES,
) {
  const guestLink = await createEventViaForm(page, {
    name: uniqueEventName(testInfo, name),
  });
  if (files.length) await uploadAsGuest(page, guestLink, files, "Ania");
  return guestLink;
}

/** Klika przycisk i czyta pobrane archiwum. */
export async function downloadZip(page: Page, button: string) {
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: button }).click(),
  ]);
  const data = await readFile(await download.path());
  return {
    name: download.suggestedFilename(),
    data,
    entries: listZipEntries(data),
  };
}
