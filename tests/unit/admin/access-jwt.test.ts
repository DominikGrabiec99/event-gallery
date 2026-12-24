import { exportJWK, exportSPKI, generateKeyPair, SignJWT } from "jose";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { verifyAccessJwt } from "@/features/admin/access-jwt";

const AUDIENCE = "aud";
type Pair = Awaited<ReturnType<typeof generateKeyPair>>;
let first: Pair;
let second: Pair;

beforeAll(async () => {
  const options = { extractable: true };
  first = await generateKeyPair("RS256", options);
  second = await generateKeyPair("RS256", options);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

let domains = 0;

/** Nowa domena (osobna pamięć kluczy) i atrapa jej endpointu z kluczami. */
async function access(kid = "k1", pair = first) {
  const teamDomain = `https://team${++domains}.cloudflareaccess.com`;
  const jwk = async (id: string, key: Pair) => ({
    ...(await exportJWK(key.publicKey)),
    kid: id,
    alg: "RS256",
  });
  const served = { keys: [await jwk(kid, pair)], failing: false };
  const fetch = vi.fn(async (url: string) => {
    expect(url).toBe(`${teamDomain}/cdn-cgi/access/certs`);
    return served.failing
      ? new Response("blad", { status: 500 })
      : Response.json({ keys: served.keys });
  });
  vi.stubGlobal("fetch", fetch);
  return {
    teamDomain,
    fetch,
    served,
    jwk,
    verify: (token: string) =>
      verifyAccessJwt(token, { teamDomain, audience: AUDIENCE }),
  };
}

type Claims = {
  iss: string;
  aud?: string;
  exp?: number | null;
  iat?: number | null;
  nbf?: number;
};

const nowS = () => Math.floor(Date.now() / 1000);

function jwt({ iss, aud = AUDIENCE, exp, iat, nbf }: Claims) {
  const token = new SignJWT({ ...(nbf && { nbf }) })
    .setIssuer(iss)
    .setAudience(aud);
  if (exp !== null) token.setExpirationTime(exp ?? nowS() + 300);
  if (iat !== null) token.setIssuedAt(iat ?? nowS());
  return token;
}

const signed = (claims: Claims, kid = "k1", pair = first) =>
  jwt(claims).setProtectedHeader({ alg: "RS256", kid }).sign(pair.privateKey);

const base64url = (value: object) =>
  Buffer.from(JSON.stringify(value)).toString("base64url");

describe("verifyAccessJwt", () => {
  it("przyjmuje poprawny token, z tolerancją 30 s", async () => {
    const { teamDomain: iss, verify } = await access();
    await expect(verify(await signed({ iss }))).resolves.toBeUndefined();
    await expect(
      verify(await signed({ iss, exp: nowS() - 20, nbf: nowS() + 20 })),
    ).resolves.toBeUndefined();
  });

  it.each([
    ["cudzy issuer", { iss: "https://inny.cloudflareaccess.com" }],
    ["cudze aud", { aud: "inna" }],
    ["wygasły", { exp: 1 }],
    ["wygasły poza tolerancją", { exp: -60 }],
    ["nbf w przyszłości", { nbf: 120 }],
    ["brak exp", { exp: null }],
    ["brak iat", { iat: null }],
  ])("odrzuca: %s", async (_name, claims: Partial<Claims>) => {
    const { teamDomain, verify } = await access();
    const relative = (value: number) => (value === 1 ? 1 : nowS() + value);
    const token = await signed({
      iss: teamDomain,
      ...claims,
      ...(typeof claims.exp === "number" && { exp: relative(claims.exp) }),
      ...(claims.nbf && { nbf: relative(claims.nbf) }),
    });
    await expect(verify(token)).rejects.toThrow();
  });

  it("odrzuca zły podpis, alg none i HS256 kluczem publicznym", async () => {
    const { teamDomain: iss, verify } = await access();
    await expect(verify(await signed({ iss }, "k1", second))).rejects.toThrow();

    const claims = { iss, aud: AUDIENCE, iat: nowS(), exp: nowS() + 300 };
    const unsigned = `${base64url({ alg: "none", kid: "k1" })}.${base64url(claims)}.`;
    await expect(verify(unsigned)).rejects.toThrow();

    const secret = new TextEncoder().encode(await exportSPKI(first.publicKey));
    const confused = await jwt({ iss })
      .setProtectedHeader({ alg: "HS256", kid: "k1" })
      .sign(secret);
    await expect(verify(confused)).rejects.toThrow();
  });

  it("po rotacji pobiera nowe klucze", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const { teamDomain: iss, verify, served, jwk, fetch } = await access();
    await verify(await signed({ iss }));
    served.keys = [await jwk("k2", second)];
    vi.setSystemTime(Date.now() + 31_000);
    await expect(
      verify(await signed({ iss }, "k2", second)),
    ).resolves.toBeUndefined();
    await expect(verify(await signed({ iss }))).rejects.toThrow();
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("seria nieznanych kid to jedno pobranie", async () => {
    const { teamDomain: iss, verify, fetch } = await access();
    const unknown = await signed({ iss }, "obcy", second);
    await Promise.all(
      Array.from({ length: 10 }, () =>
        expect(verify(unknown)).rejects.toThrow(),
      ),
    );
    for (let i = 0; i < 5; i++) {
      await expect(verify(unknown)).rejects.toThrow();
    }
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("awaria pobierania kluczy to brak dostępu", async () => {
    const { teamDomain: iss, verify, served } = await access();
    served.failing = true;
    await expect(verify(await signed({ iss }))).rejects.toThrow();
  });
});
