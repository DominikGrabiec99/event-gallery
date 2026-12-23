import { NextRequest } from "next/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { GET } from "@/app/api/e/[token]/limits/route";
import { createTestDb, seedEvent } from "../../helpers/db";

const state = vi.hoisted(() => ({ db: null as unknown }));
vi.mock("@/lib/db/client", () => ({ getDb: () => state.db }));
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: () => undefined }),
}));

let ctx: Awaited<ReturnType<typeof createTestDb>>;

beforeAll(async () => {
  ctx = await createTestDb();
  state.db = ctx.db;
});
afterAll(() => ctx.dispose());

describe("GET /api/e/[token]/limits", () => {
  it("oddaje tylko limity plików i wpisów, bez cache", async () => {
    const event = await seedEvent(ctx.db, {
      limits: '{"photoMb":7,"wishMaxChars":150,"uploadsPerGuestHour":20}',
      maxVideoSeconds: 90,
    });
    const response = await GET(new NextRequest("http://localhost/"), {
      params: Promise.resolve({ token: event.token }),
    });

    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toEqual({
      photoMb: 7,
      videoMb: 200,
      maxVideoSeconds: 90,
      wishMaxChars: 150,
    });
  });
});
