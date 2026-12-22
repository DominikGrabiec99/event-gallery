import { afterEach, describe, expect, it, vi } from "vitest";
import { randomUuid } from "@/lib/utils/uuid";

const UUID_V4 =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

describe("randomUuid", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("zwraca UUID v4", () => {
    expect(randomUuid()).toMatch(UUID_V4);
  });

  it("działa poza bezpiecznym kontekstem (http w sieci LAN)", () => {
    vi.stubGlobal("isSecureContext", false);
    const ids = new Set(Array.from({ length: 100 }, randomUuid));
    expect(ids.size).toBe(100);
    for (const id of ids) expect(id).toMatch(UUID_V4);
  });
});
