import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { NextRequest } from "next/server";
import { POST } from "@/app/api/e/[token]/access/route";
import { hashPassword } from "@/features/events/password";
import { createTestDb, seedEvent } from "../../helpers/db";

const state = vi.hoisted(() => ({
  db: null as unknown,
  origin: "http://localhost:3000",
  set: vi.fn(),
}));
vi.mock("@/lib/db/client", () => ({ getDb: () => state.db }));
vi.mock("@/lib/cloudflare/env", () => ({
  getEnv: () => ({ APP_ENV: "local" }),
}));
vi.mock("@/lib/http/origin", () => ({
  getAppOrigin: async () => state.origin,
}));
vi.mock("next/headers", () => ({ cookies: async () => ({ set: state.set }) }));

let ctx: Awaited<ReturnType<typeof createTestDb>>;
let token: string;

beforeAll(async () => {
  ctx = await createTestDb();
  state.db = ctx.db;
  ({ token } = await seedEvent(ctx.db, {
    passwordHash: await hashPassword("tajne-haslo"),
  }));
});
afterAll(() => ctx.dispose());
beforeEach(() => state.set.mockClear());

async function post(password: unknown, eventToken = token) {
  const response = await POST(
    new NextRequest("http://localhost/api", {
      method: "POST",
      body: JSON.stringify({ password }),
    }),
    { params: Promise.resolve({ token: eventToken }) },
  );
  expect(response.headers.get("cache-control")).toBe("no-store");
  return response;
}

describe("POST /api/e/[token]/access", () => {
  it("204 z ciasteczkiem; Secure tylko przy https", async () => {
    expect((await post("tajne-haslo")).status).toBe(204);
    expect(state.set).toHaveBeenLastCalledWith(
      expect.stringMatching(/^eg_access_/),
      expect.stringMatching(/^\d+\.[0-9a-f]{64}$/),
      {
        httpOnly: true,
        sameSite: "lax",
        path: "/",
        maxAge: 2_592_000,
        secure: false,
      },
    );
    state.origin = "https://galeria.example";
    await post("tajne-haslo");
    expect(state.set.mock.lastCall![2]).toMatchObject({ secure: true });
  });

  it.each([
    ["zle-haslo", undefined, 401, "WRONG_PASSWORD"],
    ["", undefined, 400, "VALIDATION_ERROR"],
    ["tajne-haslo", "brak000000", 404, "EVENT_NOT_FOUND"],
    ["tajne-haslo", "zly-token", 404, "EVENT_NOT_FOUND"],
  ])("%j (%s): %i %s", async (password, eventToken, status, code) => {
    const response = await post(password, eventToken);
    expect(response.status).toBe(status);
    expect(await response.json()).toMatchObject({ error: { code } });
    expect(state.set).not.toHaveBeenCalled();
  });
});
