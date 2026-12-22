import { getCloudflareContext } from "@opennextjs/cloudflare";

/** Bindingi i zmienne Workera (D1, R2, vars). Jedyne miejsce, które czyta kontekst Cloudflare. */
export function getEnv(): CloudflareEnv {
  return getCloudflareContext().env;
}
