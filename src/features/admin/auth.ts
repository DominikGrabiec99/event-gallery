import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { readAccessConfig, readAppEnv } from "@/lib/cloudflare/config";
import { getEnv } from "@/lib/cloudflare/env";
import { isLocalHost } from "@/lib/http/origin";
import { verifyAccessJwt } from "./access-jwt";

/** Kod błędu bez treści tokenu i wartości konfiguracji. */
function errorCode(error: unknown): string {
  const { code, name } = error as { code?: string; name?: string };
  return code ?? name ?? "UNKNOWN";
}

/**
 * Wpuszcza tylko admina z ważnym tokenem Cloudflare Access. Bypass działa
 * wyłącznie przy `APP_ENV=local` i adresie z tego komputera albo domowej sieci.
 * Brak dostępu (także błąd konfiguracji) = 404, żeby nie zdradzać panelu.
 */
export async function requireAdmin(): Promise<void> {
  // headers() najpierw: oznacza stronę jako dynamiczną, zanim sięgniemy po
  // bindingi Cloudflare (getEnv() nie może działać przy statycznym prerenderze).
  const requestHeaders = await headers();
  const env = getEnv();
  try {
    if (
      readAppEnv(env) === "local" &&
      env.ADMIN_DEV_BYPASS === "1" &&
      isLocalHost(requestHeaders.get("host"))
    ) {
      return;
    }
    const token = requestHeaders.get("cf-access-jwt-assertion");
    if (token) {
      await verifyAccessJwt(token, readAccessConfig(env));
      return;
    }
    console.warn("Panel: odmowa dostępu", "NO_TOKEN");
  } catch (error) {
    console.warn("Panel: odmowa dostępu", errorCode(error));
  }
  notFound();
}
