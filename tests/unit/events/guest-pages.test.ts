/**
 * Test strukturalny: każda `page.tsx` pod `src/app/e` renderuje wyłącznie to,
 * co odda `withOpenEvent` (blokada hasłem). Nowe strony trafiają tu same.
 */
import { readdirSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { describe, expect, it, vi } from "vitest";

const { withOpenEvent } = vi.hoisted(() => ({ withOpenEvent: vi.fn() }));
vi.mock("@/features/events/components/open-event", () => ({ withOpenEvent }));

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
      ]),
    );
  });

  it.each(pages)("%s idzie przez withOpenEvent", async (file) => {
    const page = (await import(pathToFileURL(`${APP}/${file}`).href)) as {
      default: (props: unknown) => unknown;
    };
    const gated = Symbol("wynik blokady");
    const params = Promise.resolve({ eventRef: "test-0000000000" });
    withOpenEvent.mockReset().mockReturnValue(gated);

    expect(page.default({ params })).toBe(gated);
    expect(withOpenEvent).toHaveBeenCalledExactlyOnceWith(
      params,
      expect.any(Function),
    );
  });
});
