/**
 * Niezależny weryfikator presigned URL (SigV4, S3) na `node:crypto`: tak, jak
 * sprawdza je serwer. Używany w testach adaptera i przez atrapę R2.
 */
import { createHash, createHmac, timingSafeEqual } from "node:crypto";

export type PresignedRequest = {
  method: string;
  url: string;
  /** Nagłówki żądania (bez `host`, bierzemy go z adresu). */
  headers: Headers;
};

export type Credentials = { accessKeyId: string; secretAccessKey: string };

/** Kodowanie RFC 3986: poza literami, cyframi i `-._~` wszystko jako %XX. */
const encode = (text: string) =>
  encodeURIComponent(text).replace(
    /[!'()*]/g,
    (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`,
  );

const sha256 = (text: string) =>
  createHash("sha256").update(text).digest("hex");
const hmac = (key: string | Buffer, text: string) =>
  createHmac("sha256", key).update(text).digest();

/** `20280617T190000Z` → unix ms; NaN dla innego zapisu. */
function parseAmzDate(value: string): number {
  return Date.parse(
    value.replace(
      /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/,
      "$1-$2-$3T$4:$5:$6Z",
    ),
  );
}

/** null = podpis przyjęty; inaczej powód odmowy. */
export function verifyPresigned(
  request: PresignedRequest,
  { accessKeyId, secretAccessKey }: Credentials,
  now = Date.now(),
): string | null {
  const url = new URL(request.url);
  // Bez URLSearchParams: „+” znaczy tu plus, nie spację.
  const params = url.search
    .slice(1)
    .split("&")
    .map((pair) => {
      const [name, ...value] = pair.split("=");
      return [name, value.join("=")].map(decodeURIComponent);
    });
  const query = new Map(params.map(([name, value]) => [name, value]));
  const signature = query.get("X-Amz-Signature") ?? "";
  const date = query.get("X-Amz-Date") ?? "";
  const [keyId, ...scope] = (query.get("X-Amz-Credential") ?? "").split("/");
  const signedHeaders = query.get("X-Amz-SignedHeaders") ?? "";
  if (query.get("X-Amz-Algorithm") !== "AWS4-HMAC-SHA256") return "algorithm";
  if (keyId !== accessKeyId) return "access key";
  if (scope.length !== 4 || scope[0] !== date.slice(0, 8)) return "scope";

  const issuedAt = parseAmzDate(date);
  const expiresS = Number(query.get("X-Amz-Expires"));
  if (!(expiresS > 0 && expiresS <= 7 * 24 * 60 * 60)) return "expires";
  if (!(now >= issuedAt - 15 * 60 * 1000)) return "not yet valid";
  if (!(now < issuedAt + expiresS * 1000)) return "expired";

  const canonicalQuery = params
    .filter(([name]) => name !== "X-Amz-Signature")
    .map(([name, value]) => `${encode(name)}=${encode(value)}`)
    .sort()
    .join("&");
  const headerNames = signedHeaders.split(";");
  if (!headerNames.includes("host")) return "host not signed";
  const canonicalHeaders = headerNames
    .map((name) => {
      const value = name === "host" ? url.host : request.headers.get(name);
      return `${name}:${(value ?? "").trim().replace(/\s+/g, " ")}\n`;
    })
    .join("");
  const canonicalRequest = [
    request.method,
    url.pathname
      .split("/")
      .map((segment) => encode(decodeURIComponent(segment)))
      .join("/"),
    canonicalQuery,
    canonicalHeaders,
    signedHeaders,
    "UNSIGNED-PAYLOAD",
  ].join("\n");
  const stringToSign = [
    "AWS4-HMAC-SHA256",
    date,
    scope.join("/"),
    sha256(canonicalRequest),
  ].join("\n");
  const signingKey = scope.reduce<string | Buffer>(
    hmac,
    `AWS4${secretAccessKey}`,
  );
  const expected = hmac(signingKey, stringToSign).toString("hex");
  const matches =
    signature.length === expected.length &&
    timingSafeEqual(Buffer.from(signature), Buffer.from(expected));
  return matches ? null : "signature";
}
