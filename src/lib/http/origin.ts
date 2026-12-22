import { headers } from "next/headers";
import { getEnv } from "@/lib/cloudflare/env";

/**
 * Publiczny adres aplikacji do linków i kodów QR. Najpierw `APP_URL`
 * (stały adres, np. domena albo IP w sieci LAN przy testach z telefonu),
 * w przeciwnym razie adres z bieżącego żądania.
 */
export async function getAppOrigin(): Promise<string> {
  const configured = getEnv().APP_URL;
  if (configured) return configured.replace(/\/+$/, "");

  const requestHeaders = await headers();
  const host =
    requestHeaders.get("x-forwarded-host") ?? requestHeaders.get("host");
  const proto =
    requestHeaders.get("x-forwarded-proto") ??
    (host?.startsWith("localhost") ? "http" : "https");
  return `${proto}://${host ?? "localhost:3000"}`;
}
