/**
 * Hasło wydarzenia: skrót PBKDF2 do bazy i podpisane ciasteczko dostępu.
 * Wyłącznie WebCrypto (działa w Workers i w Node).
 */
import { fromHex, toHex } from "@/lib/utils/hex";
import { normalizePassword } from "@/lib/validation/password";

/** Więcej niż 100 000 iteracji PBKDF2 runtime Workers odrzuca. */
const ITERATIONS = 100_000;
const PREFIX = `pbkdf2-sha256$${ITERATIONS}`;
const SALT_BYTES = 16;
export const ACCESS_MAX_AGE_S = 30 * 24 * 60 * 60;

const encode = (text: string) => new TextEncoder().encode(text);

async function derive(
  password: string,
  salt: Uint8Array<ArrayBuffer>,
): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey(
    "raw",
    encode(normalizePassword(password)),
    "PBKDF2",
    false,
    ["deriveBits"],
  );
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", hash: "SHA-256", salt, iterations: ITERATIONS },
    key,
    256,
  );
  return new Uint8Array(bits);
}

/** `pbkdf2-sha256$100000$<sól>$<skrót>` z losową solą. */
export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(SALT_BYTES));
  return `${PREFIX}$${toHex(salt)}$${toHex(await derive(password, salt))}`;
}

/** Porównanie w czasie niezależnym od miejsca pierwszej różnicy. */
function equalBytes(a: Uint8Array, b: Uint8Array): boolean {
  let difference = a.length ^ b.length;
  for (let i = 0; i < a.length; i++) difference |= a[i] ^ b[i];
  return difference === 0;
}

export async function verifyPassword(
  password: string,
  stored: string,
): Promise<boolean> {
  const [algorithm, iterations, salt, hash, ...rest] = stored.split("$");
  const saltBytes = fromHex(salt ?? "");
  const hashBytes = fromHex(hash ?? "");
  if (`${algorithm}$${iterations}` !== PREFIX || rest.length) return false;
  if (!saltBytes || !hashBytes) return false;
  return equalBytes(await derive(password, saltBytes), hashBytes);
}

export function accessCookieName(eventId: string): string {
  return `eg_access_${eventId}`;
}

/** Kluczem jest skrót hasła, więc zmiana hasła (nowa sól) unieważnia ciasteczka. */
function hmacKey(passwordHash: string) {
  return crypto.subtle.importKey(
    "raw",
    encode(passwordHash),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"],
  );
}

const signedText = (eventId: string, expiresAt: string) =>
  encode(`${eventId}.${expiresAt}`);

/** Wartość ciasteczka `<exp>.<HMAC>`; `exp` w sekundach. */
export async function createAccessToken(
  passwordHash: string,
  eventId: string,
  now = Date.now(),
): Promise<string> {
  const expiresAt = String(Math.floor(now / 1000) + ACCESS_MAX_AGE_S);
  const signature = await crypto.subtle.sign(
    "HMAC",
    await hmacKey(passwordHash),
    signedText(eventId, expiresAt),
  );
  return `${expiresAt}.${toHex(signature)}`;
}

export async function verifyAccessToken(
  token: string,
  passwordHash: string,
  eventId: string,
  now = Date.now(),
): Promise<boolean> {
  const [expiresAt, signature, ...rest] = token.split(".");
  const signatureBytes = fromHex(signature ?? "");
  if (rest.length || !signatureBytes) return false;
  if (!(Number(expiresAt) * 1000 > now)) return false;
  return crypto.subtle.verify(
    "HMAC",
    await hmacKey(passwordHash),
    signatureBytes,
    signedText(eventId, expiresAt),
  );
}
