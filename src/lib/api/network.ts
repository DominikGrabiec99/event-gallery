import { toHex } from "@/lib/utils/hex";

export function clientIp(request: Request): string {
  return (
    request.headers.get("cf-connecting-ip") ??
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ??
    "unknown"
  );
}

/**
 * SHA-256 z IP i id wydarzenia — do limitów (wysyłki, próby hasła) bez
 * zapisywania adresu IP.
 */
export async function hashNetwork(
  ip: string,
  eventId: string,
): Promise<string> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(`${ip}:${eventId}`),
  );
  return toHex(digest);
}
