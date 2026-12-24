/**
 * `test` z Playwrighta, który nie przechodzi, gdy przeglądarka zgłosi w konsoli
 * naruszenie CSP (nagłówki dokłada Worker, więc pod `next dev` ich nie ma).
 */
import { test as base, expect, type BrowserContext } from "@playwright/test";

const violations: string[] = [];

/** Także dla kontekstów tworzonych poza fixturami (osobny profil gościa). */
export function watchCsp(context: BrowserContext): void {
  context.on("console", (message) => {
    if (/Content.Security.Policy/i.test(message.text())) {
      violations.push(message.text());
    }
  });
}

export const test = base.extend<{ cspGuard: void }>({
  cspGuard: [
    async ({ context, browser }, use) => {
      violations.length = 0;
      watchCsp(context);
      const newContext = browser.newContext.bind(browser);
      browser.newContext = async (options) => {
        const created = await newContext(options);
        watchCsp(created);
        return created;
      };
      await use();
      browser.newContext = newContext;
      expect(violations, "naruszenia CSP").toEqual([]);
    },
    { auto: true },
  ],
});

export { expect };
