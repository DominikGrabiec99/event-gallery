/**
 * Test strukturalny: każdy `route.ts` pod `src/app/api/admin` wywołany bez
 * dostępu admina daje 404, zanim sięgnie do bazy. Nowe trasy trafiają tu same.
 */
import { NextRequest } from "next/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { ExportFilesPage } from "@/lib/validation/export";
import { createTestDb, createTestStorage, seedEvent } from "../../helpers/db";
import { findRoutes } from "../../helpers/routes";

const state = vi.hoisted(() => ({
  db: null as unknown,
  storage: null as unknown,
  env: {} as { APP_ENV?: string; ADMIN_DEV_BYPASS?: string },
  dbCalls: 0,
}));
vi.mock("@/lib/db/client", () => ({
  getDb: () => {
    state.dbCalls++;
    return state.db;
  },
}));
vi.mock("@/lib/storage", () => ({ getStorage: () => state.storage }));
vi.mock("@/lib/cloudflare/env", () => ({ getEnv: () => state.env }));
vi.mock("next/headers", () => ({
  headers: async () => new Headers({ host: "localhost" }),
}));

const api = findRoutes("api/admin");
const { routes } = api;
/** Trasy jednego wydarzenia (poza nimi jest tylko sprawdzenie sesji). */
const eventRoutes = routes.filter((file) => file.startsWith("events/"));

let ctx: Awaited<ReturnType<typeof createTestDb>>;
let eventId: string;

beforeAll(async () => {
  ctx = await createTestDb();
  state.db = ctx.db;
  state.storage = createTestStorage().storage;
  ({ id: eventId } = await seedEvent(ctx.db));
});
afterAll(() => ctx.dispose());

const handlers = (file: string, id = eventId, query = "") =>
  api.handlers(
    file,
    (method) =>
      new NextRequest(`http://localhost/api/admin${query}`, {
        method,
        body:
          method === "POST"
            ? JSON.stringify({
                mediaIds: [crypto.randomUUID()],
                includeUnpublished: false,
              })
            : undefined,
      }),
    { id },
  );

describe("trasy API admina", () => {
  it("lista plików obejmuje trasy eksportu", () => {
    expect(routes).toEqual(
      expect.arrayContaining([
        "events/[id]/export/files/route.ts",
        "events/[id]/export/links/route.ts",
        "events/[id]/export/wishes/route.ts",
        "events/[id]/guestbook/photos/route.ts",
      ]),
    );
  });

  it.each(routes)("%s: bez dostępu 404 i bez odczytu bazy", async (file) => {
    state.env = {};
    state.dbCalls = 0;
    const found = await handlers(file);
    expect(found.length).toBeGreaterThan(0);
    for (const { method, call } of found) {
      await expect(call(), `${method} ${file}`).rejects.toMatchObject({
        digest: "NEXT_HTTP_ERROR_FALLBACK;404",
      });
    }
    expect(state.dbCalls).toBe(0);
  });

  it("sprawdzenie sesji: 204 bez cache", async () => {
    state.env = { APP_ENV: "local", ADMIN_DEV_BYPASS: "1" };
    const [session] = await handlers("session/route.ts");
    const response = await session.call();
    expect(response.status).toBe(204);
    expect(response.headers.get("cache-control")).toBe("no-store");
  });

  it.each(eventRoutes)("%s: odpowiada bez cache", async (file) => {
    state.env = { APP_ENV: "local", ADMIN_DEV_BYPASS: "1" };
    for (const { call } of await handlers(file)) {
      const response = await call();
      expect(response.status).toBe(200);
      expect(response.headers.get("cache-control")).toBe("no-store");
    }
  });

  it.each(eventRoutes)("%s: nieznane wydarzenie to JSON 404", async (file) => {
    state.env = { APP_ENV: "local", ADMIN_DEV_BYPASS: "1" };
    for (const id of [crypto.randomUUID(), "nie-uuid"]) {
      for (const { call } of await handlers(file, id)) {
        const response = await call();
        expect(response.status).toBe(404);
        expect(await response.json()).toMatchObject({
          error: { code: "EVENT_NOT_FOUND" },
        });
      }
    }
  });

  it.each(eventRoutes)("%s: usuwane wydarzenie to 404", async (file) => {
    state.env = { APP_ENV: "local", ADMIN_DEV_BYPASS: "1" };
    const { id } = await seedEvent(ctx.db, { deletingAt: 1 });
    for (const { call } of await handlers(file, id)) {
      expect((await call()).status).toBe(404);
    }
  });

  it("odrzuca złe parametry i ustawia typ pliku z wpisami", async () => {
    state.env = { APP_ENV: "local", ADMIN_DEV_BYPASS: "1" };
    const [files] = await handlers(
      "events/[id]/export/files/route.ts",
      eventId,
      "?cursor=zly",
    );
    expect((await files.call()).status).toBe(400);

    const [wishes] = await handlers("events/[id]/export/wishes/route.ts");
    const response = await wishes.call();
    expect(response.headers.get("content-type")).toBe(
      "text/plain; charset=utf-8",
    );
    expect(response.headers.get("content-disposition")).toBe(
      'attachment; filename="test_wpisy.txt"',
    );
    const [list] = await handlers("events/[id]/export/files/route.ts");
    const { wishesStamp } = (await (
      await list.call()
    ).json()) as ExportFilesPage;
    expect(response.headers.get("x-wishes-stamps")).toBe(wishesStamp);
    // BOM przetrwał kodowanie odpowiedzi.
    expect([
      ...new Uint8Array(await response.arrayBuffer()).slice(0, 3),
    ]).toEqual([0xef, 0xbb, 0xbf]);
  });
});
