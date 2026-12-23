/**
 * Test strukturalny: każdy `route.ts` pod `src/app/api/e` (poza `access`)
 * wywołany bez ciasteczka dla wydarzenia z hasłem odpowiada 401. Nowe trasy
 * trafiają tu same.
 */
import { readdirSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import {
  createAccessToken,
  accessCookieName,
} from "@/features/events/password";
import type { Db } from "@/lib/db/client";
import { createTestDb, createTestStorage, seedEvent } from "../../helpers/db";

const state = vi.hoisted(() => ({
  db: null as unknown,
  storage: null as unknown,
  cookies: new Map<string, string>(),
}));
vi.mock("@/lib/db/client", () => ({ getDb: () => state.db }));
vi.mock("@/lib/storage", () => ({ getStorage: () => state.storage }));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) =>
      state.cookies.has(name)
        ? { name, value: state.cookies.get(name) }
        : undefined,
  }),
}));

const API = fileURLToPath(new URL("../../../src/app/api/e", import.meta.url));
/** Jedyna trasa, która celowo omija blokadę. */
const ACCESS_ROUTE = "[token]/access/route.ts";
const routes = readdirSync(API, { recursive: true, encoding: "utf8" })
  .filter((file) => /(^|\/)route\.[jt]sx?$/.test(file))
  .filter((file) => file !== ACCESS_ROUTE);

const METHODS = ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"];
type Handler = (
  request: NextRequest,
  ctx: { params: Promise<Record<string, string>> },
) => Promise<Response>;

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

async function handlers(file: string) {
  const route = (await import(pathToFileURL(`${API}/${file}`).href)) as Record<
    string,
    Handler
  >;
  return METHODS.filter((method) => method in route).map((method) => ({
    method,
    call: () =>
      route[method](
        new NextRequest(`http://localhost/api/e/${token}`, { method }),
        {
          // Każdy parametr ścieżki poza tokenem to identyfikator (UUID).
          params: Promise.resolve(
            Object.fromEntries(
              [...file.matchAll(/\[(\w+)\]/g)].map(([, name]) => [
                name,
                name === "token" ? token : crypto.randomUUID(),
              ]),
            ),
          ),
        },
      ),
  }));
}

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
