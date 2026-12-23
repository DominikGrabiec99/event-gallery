import { sha256Hex } from "@/lib/utils/hex";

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
export function hashNetwork(ip: string, eventId: string): Promise<string> {
  return sha256Hex(`${ip}:${eventId}`);
}
