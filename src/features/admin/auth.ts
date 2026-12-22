import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { getEnv } from "@/lib/cloudflare/env";

/**
 * Wpuszcza tylko admina: lokalnie przez ADMIN_DEV_BYPASS=1, po deployu przez
 * Cloudflare Access (nagłówek z JWT). Pełna weryfikacja podpisu JWT — Faza 8.
 * Brak dostępu = 404, żeby nie zdradzać istnienia panelu.
 */
export async function requireAdmin(): Promise<void> {
  // headers() najpierw: oznacza stronę jako dynamiczną, zanim sięgniemy po
  // bindingi Cloudflare (getEnv() nie może działać przy statycznym prerenderze).
  const requestHeaders = await headers();
  if (getEnv().ADMIN_DEV_BYPASS === "1") return;
  if (!requestHeaders.get("cf-access-jwt-assertion")) {
    notFound();
  }
}
