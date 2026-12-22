// Zmienne opcjonalne z .dev.vars (lokalnie) albo sekretów Workera — `wrangler types`
// nie generuje ich z wrangler.jsonc.
interface CloudflareEnv {
  /** "1" = panel admina bez Cloudflare Access (tylko development). */
  ADMIN_DEV_BYPASS?: string;
  /** Stały publiczny adres do linków i QR, np. http://192.168.0.10:3000 (opcjonalnie). */
  APP_URL?: string;
}
