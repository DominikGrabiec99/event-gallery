import { toHex } from "@/lib/utils/hex";
import { importHmacKey } from "@/lib/utils/hmac";

export function clientIp(request: Request): string {
  return (
    request.headers.get("cf-connecting-ip") ??
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ??
    "unknown"
  );
}

/**
 * Adres, który liczymy jako jedną sieć: IPv4 w całości, IPv6 do /64 (telefon
 * zmienia końcówkę, a całe /64 to zwykle jedno łącze). Nierozpoznany napis
 * zostaje bez zmian.
 */
function networkOf(ip: string): string {
  const address = ip.split("%")[0];
  if (!address.includes(":") || !URL.canParse(`http://[${address}]`)) return ip;
  // Zapis kanoniczny (małe litery, bez zer wiodących, IPv4 jako dwie grupy).
  const canonical = new URL(`http://[${address}]`).hostname.slice(1, -1);
  const [head, tail] = canonical.split("::");
  const groups = head ? head.split(":") : [];
  if (tail !== undefined) {
    const rest = tail ? tail.split(":") : [];
    groups.push(...Array(8 - groups.length - rest.length).fill("0"), ...rest);
  }
  // IPv4 zapisane jako IPv6 (::ffff:a.b.c.d) to osobne adresy, nie jedno /64.
  if (groups.slice(0, 6).join(":") === "0:0:0:0:0:ffff") {
    return groups
      .slice(6)
      .flatMap((group) => {
        const value = parseInt(group, 16);
        return [value >> 8, value & 0xff];
      })
      .join(".");
  }
  return `${groups.slice(0, 4).join(":")}::/64`;
}

/**
 * HMAC-SHA256 z sieci i id wydarzenia — do limitów (wysyłki, próby hasła) bez
 * zapisywania adresu IP. Bez sekretu nie da się odtworzyć adresu z bazy.
 */
export async function hashNetwork(
  ip: string,
  eventId: string,
  secret: string,
): Promise<string> {
  const signature = await crypto.subtle.sign(
    "HMAC",
    await importHmacKey(secret),
    new TextEncoder().encode(`${networkOf(ip)}:${eventId}`),
  );
  return toHex(signature);
}
