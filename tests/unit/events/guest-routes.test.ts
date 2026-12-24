/**
 * Test strukturalny: każdy `route.ts` pod `src/app/api/e` (poza `access`)
 * wywołany bez ciasteczka dla wydarzenia z hasłem odpowiada 401. Nowe trasy
 * trafiają tu same.
 */
import { NextRequest } from "next/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import {
  createAccessToken,
  accessCookieName,
} from "@/features/events/password";
import type { Db } from "@/lib/db/client";
import { createTestDb, createTestStorage, seedEvent } from "../../helpers/db";
import { findRoutes } from "../../helpers/routes";

const state = vi.hoisted(() => ({
  db: null as unknown,
  storage: null as unknown,
  cookies: new Map<string, string>(),
}));
vi.mock("@/lib/db/client", () => ({ getDb: () => state.db }));
vi.mock("@/lib/storage", () => ({ getStorage: () => state.storage }));
vi.mock("@/lib/cloudflare/env", () => ({
  getEnv: () => ({ APP_ENV: "local" }),
}));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) =>
      state.cookies.has(name)
        ? { name, value: state.cookies.get(name) }
        : undefined,
  }),
}));

/** Jedyna trasa, która celowo omija blokadę. */
const ACCESS_ROUTE = "[token]/access/route.ts";
const api = findRoutes("api/e");
const routes = api.routes.filter((file) => file !== ACCESS_ROUTE);

let ctx: Awaited<ReturnType<typeof createTestDb>>;
let token: string;
let eventId: string;
const passwordHash = "pbkdf2-sha256$100000$aa$bb";

beforeAll(async () => {
  ctx = await createTestDb();
  state.db = ctx.db satisfies Db;
  state.storage = createTestStorage().storage;
  ({ token, id: eventId } = await seedEvent(ctx.db, { passwordHash }));
});
afterAll(() => ctx.dispose());

/** Każdy parametr ścieżki poza tokenem to identyfikator (UUID). */
const params = (file: string, eventToken: string) =>
  Object.fromEntries(
    [...file.matchAll(/\[(\w+)\]/g)].map(([, name]) => [
      name,
      name === "token" ? eventToken : crypto.randomUUID(),
    ]),
  );

const handlers = (file: string) =>
  api.handlers(
    file,
    (method) => new NextRequest(`http://localhost/api/e/${token}`, { method }),
    params(file, token),
  );

describe("trasy gościa bez hasła", () => {
  it("lista plików obejmuje znane trasy", () => {
    expect(routes).toEqual(
      expect.arrayContaining([
        "[token]/media/route.ts",
        "[token]/uploads/[mediaId]/complete/route.ts",
        "[token]/media/[mediaId]/route.ts",
      ]),
    );
  });

  it.each(routes)("%s: 401 PASSWORD_REQUIRED", async (file) => {
    const found = await handlers(file);
    expect(found.length).toBeGreaterThan(0);
    for (const { method, call } of found) {
      const response = await call();
      expect(response.status, `${method} ${file}`).toBe(401);
      expect(await response.json()).toMatchObject({
        error: { code: "PASSWORD_REQUIRED" },
      });
    }
  });

  it.each(routes)("%s: z ciasteczkiem przechodzi blokadę", async (file) => {
    state.cookies.set(
      accessCookieName(eventId),
      await createAccessToken(passwordHash, eventId),
    );
    for (const { method, call } of await handlers(file)) {
      expect((await call()).status, `${method} ${file}`).not.toBe(401);
    }
    state.cookies.clear();
  });
});

describe("trasy gościa usuwanego wydarzenia", () => {
  it.each(api.routes)("%s: 404 od pierwszego kroku", async (file) => {
    const event = await seedEvent(ctx.db, { deletingAt: 1 });
    const found = await api.handlers(
      file,
      (method) =>
        new NextRequest(`http://localhost/api/e/${event.token}`, {
          method,
          // Trasa `access` czyta treść dopiero przed wyszukaniem wydarzenia.
          ...(file === ACCESS_ROUTE && {
            body: JSON.stringify({ password: "dowolne" }),
          }),
        }),
      params(file, event.token),
    );
    for (const { method, call } of found) {
      const response = await call();
      expect(response.status, `${method} ${file}`).toBe(404);
      expect(await response.json()).toMatchObject({
        error: { code: "EVENT_NOT_FOUND" },
      });
    }
  });
});
