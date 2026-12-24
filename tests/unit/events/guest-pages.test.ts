/**
 * Test strukturalny: każda `page.tsx` pod `src/app/e` renderuje wyłącznie to,
 * co odda `withOpenEvent` (blokada hasłem). Nowe strony trafiają tu same.
 */
import { readdirSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { describe, expect, it, vi } from "vitest";

const { withOpenEvent, withEventNotice } = vi.hoisted(() => ({
  withOpenEvent: vi.fn(),
  withEventNotice: vi.fn(),
}));
vi.mock("@/features/events/components/open-event", () => ({
  withOpenEvent,
  withEventNotice,
}));

/**
 * Jawna lista stron dostępnych przed hasłem. Dostają tylko `EventNotice`;
 * nowa pozycja wymaga świadomej decyzji.
 */
const PUBLIC_PAGES = ["[eventRef]/privacy/page.tsx"];

const APP = fileURLToPath(new URL("../../../src/app/e", import.meta.url));
const pages = readdirSync(APP, { recursive: true, encoding: "utf8" }).filter(
  (file) => /(^|\/)page\.[jt]sx?$/.test(file),
);

describe("strony gościa", () => {
  it("lista obejmuje znane strony", () => {
    expect(pages).toEqual(
      expect.arrayContaining([
        "[eventRef]/page.tsx",
        "[eventRef]/gallery/page.tsx",
        "[eventRef]/wishes/new/page.tsx",
        "[eventRef]/wishes/[wishId]/page.tsx",
        ...PUBLIC_PAGES,
      ]),
    );
  });

  const renderPage = async (file: string, gate: typeof withOpenEvent) => {
    const page = (await import(pathToFileURL(`${APP}/${file}`).href)) as {
      default: (props: unknown) => unknown;
    };
    const gated = Symbol("wynik blokady");
    const params = Promise.resolve({ eventRef: "test-0000000000" });
    withOpenEvent.mockReset();
    withEventNotice.mockReset();
    gate.mockReturnValue(gated);

    expect(page.default({ params })).toBe(gated);
    expect(gate).toHaveBeenCalledExactlyOnceWith(params, expect.any(Function));
  };

  it.each(pages.filter((file) => !PUBLIC_PAGES.includes(file)))(
    "%s idzie przez withOpenEvent",
    (file) => renderPage(file, withOpenEvent),
  );

  it.each(PUBLIC_PAGES)("%s dostaje tylko EventNotice", (file) =>
    renderPage(file, withEventNotice),
  );
});
