// Zmienne z .dev.vars (lokalnie) albo z konfiguracji i sekretów Workera. Nie
// wszystkie są w wrangler.jsonc, więc nie każdą wygeneruje `wrangler types`.
// Znaczenie i walidacja: src/lib/cloudflare/config.ts.
interface CloudflareEnv {
  /** `local` albo `production`; brak = dostęp zamknięty. */
  APP_ENV?: string;
  STORAGE_DRIVER?: string;
  R2_S3_ENDPOINT?: string;
  R2_BUCKET_NAME?: string;
  R2_ACCESS_KEY_ID?: string;
  R2_SECRET_ACCESS_KEY?: string;
  UPLOADER_HASH_SECRET?: string;
  ACCESS_TEAM_DOMAIN?: string;
  ACCESS_AUD?: string;
  /** "1" = panel admina bez Cloudflare Access (tylko development). */
  ADMIN_DEV_BYPASS?: string;
  /** Stały publiczny adres do linków i QR, np. http://192.168.0.10:3000. */
  APP_URL?: string;
  /** `delete` = cron kasuje; inaczej tylko raportuje. */
  CRON_MODE?: string;
}
