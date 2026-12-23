import { describe, expect, it } from "vitest";
import {
  ACCESS_MAX_AGE_S,
  createAccessToken,
  hashPassword,
  verifyAccessToken,
  verifyPassword,
} from "@/features/events/password";

const NOW = 1_800_000_000_000;

describe("skrót hasła", () => {
  it("ma ustalony format, losową sól i rozpoznaje tylko dobre hasło", async () => {
    const stored = await hashPassword("tajne-haslo");
    expect(stored).toMatch(
      /^pbkdf2-sha256\$100000\$[0-9a-f]{32}\$[0-9a-f]{64}$/,
    );
    expect(await hashPassword("tajne-haslo")).not.toBe(stored);
    expect(await verifyPassword("tajne-haslo", stored)).toBe(true);
    expect(await verifyPassword("tajne-hasło", stored)).toBe(false);
    expect(await verifyPassword("Tajne-haslo", stored)).toBe(false);
  });

  it("normalizuje Unicode i przycina spacje", async () => {
    // „ó” złożone z dwóch znaków i pełnej szerokości „１”.
    const stored = await hashPassword("  zo\u0301łw-\uff11\uff12  ");
    expect(await verifyPassword("zółw-12", stored)).toBe(true);
  });

  it("odrzuca uszkodzony zapis", async () => {
    const stored = await hashPassword("tajne-haslo");
    const [algorithm, iterations, salt, hash] = stored.split("$");
    for (const broken of [
      "",
      "tajne-haslo",
      `${algorithm}$1$${salt}$${hash}`,
      `md5$${iterations}$${salt}$${hash}`,
      `${algorithm}$${iterations}$zz$${hash}`,
      `${algorithm}$${iterations}$${salt}$`,
      `${algorithm}$${iterations}$${salt}$${hash.slice(0, -2)}`,
      `${stored}$dalej`,
    ]) {
      expect(await verifyPassword("tajne-haslo", broken), broken).toBe(false);
    }
  });
});

describe("ciasteczko dostępu", () => {
  const hash = "pbkdf2-sha256$100000$aa$bb";

  it("jest ważne 30 dni dla swojego wydarzenia i hasła", async () => {
    const token = await createAccessToken(hash, "event-1", NOW);
    const end = NOW + ACCESS_MAX_AGE_S * 1000;
    expect(await verifyAccessToken(token, hash, "event-1", NOW)).toBe(true);
    expect(await verifyAccessToken(token, hash, "event-1", end - 1)).toBe(true);
    expect(await verifyAccessToken(token, hash, "event-1", end)).toBe(false);
    expect(await verifyAccessToken(token, hash, "event-2", NOW)).toBe(false);
    // Zmiana hasła = nowa sól = inny klucz podpisu.
    expect(await verifyAccessToken(token, `${hash}0`, "event-1", NOW)).toBe(
      false,
    );
  });

  it("odrzuca podmienioną wartość", async () => {
    const token = await createAccessToken(hash, "event-1", NOW);
    const [expiresAt, signature] = token.split(".");
    for (const forged of [
      "",
      expiresAt,
      `${Number(expiresAt) + 1}.${signature}`,
      `${expiresAt}.${signature.replace(/.$/, (c) => (c === "0" ? "1" : "0"))}`,
      `${expiresAt}.xx`,
      `${token}.dalej`,
    ]) {
      expect(await verifyAccessToken(forged, hash, "event-1", NOW)).toBe(false);
    }
  });
});
