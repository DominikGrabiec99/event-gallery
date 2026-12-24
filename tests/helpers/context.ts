import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  webkit,
  type Browser,
  type BrowserContext,
  type BrowserContextOptions,
  type Page,
} from "@playwright/test";
import { watchCsp } from "./test";

/**
 * Kontekst, w którym przeglądarka zapisuje pliki w IndexedDB: WebKit w zwykłym
 * (ulotnym) tego nie robi, więc dostaje profil na dysku, jak prawdziwe Safari.
 * Dialogi (przeładowanie z niewysłanymi plikami) akceptuje.
 */
export async function openStoringContext(
  browserName: string,
  browser: Browser,
  options: BrowserContextOptions,
): Promise<{ context: BrowserContext; close(): Promise<void> }> {
  // Nie w `test-results`: WebKit nie przyjmuje polskich liter w ścieżce.
  const profile =
    browserName === "webkit"
      ? await mkdtemp(path.join(tmpdir(), "webkit-profile-"))
      : null;
  const context = profile
    ? await webkit.launchPersistentContext(profile, options)
    : await browser.newContext(options);
  // Konteksty z `newContext` obserwuje już fixture.
  if (profile) watchCsp(context);
  context.on("page", acceptDialogs);
  context.pages().forEach(acceptDialogs);
  return {
    context,
    async close() {
      await context.close();
      if (profile) await rm(profile, { recursive: true, force: true });
    },
  };
}

function acceptDialogs(page: Page) {
  page.on("dialog", (dialog) => void dialog.accept().catch(() => {}));
}
