/** Poprawna konfiguracja produkcyjna do testów (same atrapy). */
export const PRODUCTION_ENV = {
  APP_ENV: "production",
  STORAGE_DRIVER: "r2",
  R2_S3_ENDPOINT: "https://account.eu.r2.cloudflarestorage.com",
  R2_BUCKET_NAME: "event-gallery-media",
  R2_ACCESS_KEY_ID: "test-access-key",
  R2_SECRET_ACCESS_KEY: "test-secret-key",
  UPLOADER_HASH_SECRET: "test-uploader-hash-secret-32-chars",
  ACCESS_TEAM_DOMAIN: "https://team.cloudflareaccess.com",
  ACCESS_AUD: "test-audience",
  APP_URL: "https://zdjecia.example.com",
};

export const LOCAL_ENV = { APP_ENV: "local", STORAGE_DRIVER: "local" };
