import { headers } from "next/headers";
import { readAppUrl } from "@/lib/cloudflare/config";
import { getEnv } from "@/lib/cloudflare/env";

/**
 * Publiczny adres aplikacji do linków i kodów QR. Najpierw `APP_URL`
 * (stały adres, np. domena albo IP w sieci LAN przy testach z telefonu),
 * w przeciwnym razie (tylko lokalnie; produkcja wymaga `APP_URL`) adres
 * z bieżącego żądania.
 */
export async function getAppOrigin(): Promise<string> {
  const configured = readAppUrl(getEnv());
  if (configured) return configured;

  const requestHeaders = await headers();
  const host =
    requestHeaders.get("x-forwarded-host") ?? requestHeaders.get("host");
  const proto =
    requestHeaders.get("x-forwarded-proto") ??
    (host?.startsWith("localhost") ? "http" : "https");
  return `${proto}://${host ?? "localhost:3000"}`;
}

/** Adres działający tylko na tym komputerze albo w domowej sieci. */
export function isLocalUrl(url: string): boolean {
  const { hostname } = new URL(url);
  if (hostname.startsWith("[")) return hostname === "[::1]";
  const ipv4 = /^(\d+)\.(\d+)\.\d+\.\d+$/.exec(hostname);
  if (ipv4) {
    const [first, second] = [Number(ipv4[1]), Number(ipv4[2])];
    return (
      [0, 10, 127].includes(first) ||
      (first === 192 && second === 168) ||
      (first === 172 && second >= 16 && second <= 31) ||
      (first === 169 && second === 254)
    );
  }
  // Nazwa bez kropki (`localhost`, nazwa komputera) działa tylko w sieci.
  return !hostname.includes(".") || /\.(local|localhost)$/.test(hostname);
}

/** `isLocalUrl` dla nagłówka `host`; brak albo dziwna wartość = nie. */
export function isLocalHost(host: string | null): boolean {
  if (!host || !/^([\w.-]+|\[::1\])(:\d+)?$/.test(host)) return false;
  const url = `http://${host}`;
  return URL.canParse(url) && isLocalUrl(url);
}
