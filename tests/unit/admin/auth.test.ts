import { exportJWK, generateKeyPair, SignJWT } from "jose";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PRODUCTION_ENV } from "../../helpers/env";

const state = {
  env: {} as Record<string, string | undefined>,
  headers: new Headers(),
};

vi.mock("@/lib/cloudflare/env", () => ({ getEnv: () => state.env }));
vi.mock("next/headers", () => ({ headers: async () => state.headers }));
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
}));

const { requireAdmin } = await import("@/features/admin/auth");

const local = { APP_ENV: "local", ADMIN_DEV_BYPASS: "1" };
const denied = () => expect(requireAdmin()).rejects.toThrow("NEXT_NOT_FOUND");

describe("requireAdmin", () => {
  beforeEach(() => {
    state.env = { ...local };
    state.headers = new Headers({ host: "localhost:3000" });
    vi.spyOn(console, "warn").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it.each([
    "localhost:3000",
    "127.0.0.1:8787",
    "[::1]:3000",
    "192.168.0.10:3000",
    "10.0.0.5:3000",
    "172.20.1.2",
    "komputer.local:3000",
  ])("bypass lokalnie pod adresem %s", async (host) => {
    state.headers = new Headers({ host });
    await expect(requireAdmin()).resolves.toBeUndefined();
  });

  it.each([
    "zdjecia.example.com",
    "8.8.8.8:3000",
    "172.32.0.1",
    "localhost.example.com",
    "evil.com@localhost",
    "localhost/@evil.com",
    "",
  ])("bez bypassu pod adresem %j", async (host) => {
    state.headers = new Headers({ host });
    await denied();
  });

  it("nie ufa x-forwarded-host", async () => {
    state.headers = new Headers({
      host: "zdjecia.example.com",
      "x-forwarded-host": "localhost",
    });
    await denied();
  });

  it.each([
    { APP_ENV: "production" },
    { APP_ENV: undefined },
    { APP_ENV: "locale" },
    { ADMIN_DEV_BYPASS: undefined },
    { ADMIN_DEV_BYPASS: "true" },
  ])("bez bypassu przy %j, także na localhost", async (override) => {
    state.env = { ...local, ...override };
    await denied();
  });

  it("sam nagłówek Access nie wpuszcza, a log ma tylko kod", async () => {
    state.env = { ...PRODUCTION_ENV };
    state.headers = new Headers({ "cf-access-jwt-assertion": "jwt" });
    await denied();
    expect(console.warn).toHaveBeenCalledWith(
      "Panel: odmowa dostępu",
      "ERR_JWS_INVALID",
    );
  });

  it("wpuszcza z ważnym tokenem Access", async () => {
    const { privateKey, publicKey } = await generateKeyPair("RS256");
    vi.stubGlobal("fetch", async () =>
      Response.json({ keys: [{ ...(await exportJWK(publicKey)), kid: "k" }] }),
    );
    const token = await new SignJWT()
      .setProtectedHeader({ alg: "RS256", kid: "k" })
      .setIssuer("https://auth-test.cloudflareaccess.com")
      .setAudience(PRODUCTION_ENV.ACCESS_AUD)
      .setIssuedAt()
      .setExpirationTime("5m")
      .sign(privateKey);
    state.env = {
      ...PRODUCTION_ENV,
      ACCESS_TEAM_DOMAIN: "https://auth-test.cloudflareaccess.com",
    };
    state.headers = new Headers({
      host: "zdjecia.example.com",
      "cf-access-jwt-assertion": token,
    });
    await expect(requireAdmin()).resolves.toBeUndefined();
  });

  it("brak konfiguracji Access zamyka panel", async () => {
    state.env = { ...PRODUCTION_ENV, ACCESS_AUD: undefined };
    state.headers = new Headers({ "cf-access-jwt-assertion": "jwt" });
    await denied();
    expect(console.warn).toHaveBeenCalledWith(
      "Panel: odmowa dostępu",
      "CONFIG",
    );
  });
});
