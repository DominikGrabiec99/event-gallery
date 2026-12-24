/**
 * Jedyne miejsce, które interpretuje zmienne środowiskowe Workera. Czyste
 * funkcje bez `getEnv()` i `next/*`, więc posłużą też cronowi. Brak albo
 * literówka to błąd (dostęp zamknięty), nigdy przejście w tryb lokalny.
 */
import { z } from "zod";

/** Zastępuje `UPLOADER_HASH_SECRET` wyłącznie przy `APP_ENV=local`. */
const LOCAL_HASH_SECRET = "local-development-uploader-hash-secret";
const HASH_SECRET_MIN_LENGTH = 32;

export class ConfigError extends Error {
  readonly code = "CONFIG";

  /** `names`: tylko nazwy zmiennych, nigdy ich wartości. */
  constructor(readonly names: string[]) {
    super(
      names.includes("APP_ENV")
        ? "Brak albo błędna zmienna APP_ENV. Lokalnie skopiuj .dev.vars.example do .dev.vars."
        : `Brak albo błędna konfiguracja: ${names.join(", ")}.`,
    );
    this.name = "ConfigError";
  }
}

function read<T extends z.ZodType>(schema: T, env: object): z.infer<T> {
  const parsed = schema.safeParse(env);
  if (parsed.success) return parsed.data;
  throw new ConfigError([
    ...new Set(parsed.error.issues.map((issue) => String(issue.path[0]))),
  ]);
}

/** Sam adres serwera (bez ścieżki i parametrów) z dozwolonym protokołem. */
function origin(protocols: string[], suffix = "") {
  return z.string().transform((value, context) => {
    const trimmed = value.replace(/\/+$/, "");
    const url = URL.canParse(trimmed) ? new URL(trimmed) : null;
    if (
      url?.origin === trimmed.toLowerCase() &&
      protocols.includes(url.protocol) &&
      url.hostname.endsWith(suffix)
    ) {
      return url.origin;
    }
    context.addIssue({ code: "custom" });
    return z.NEVER;
  });
}

const HTTPS = ["https:"];
const HTTP_OR_HTTPS = ["http:", "https:"];
/** Pusta zmienna w `.dev.vars` to brak zmiennej. */
const optional = <T extends z.ZodType>(schema: T) =>
  z.preprocess((value) => value || undefined, schema.optional());

const appEnvSchema = z.object({ APP_ENV: z.enum(["local", "production"]) });

export type AppEnv = z.infer<typeof appEnvSchema>["APP_ENV"];

export function readAppEnv(env: object): AppEnv {
  return read(appEnvSchema, env).APP_ENV;
}

const r2Shape = (protocols: string[]) => ({
  STORAGE_DRIVER: z.literal("r2"),
  R2_S3_ENDPOINT: origin(protocols),
  R2_BUCKET_NAME: z.string().regex(/^[a-z0-9][a-z0-9-]*$/),
  R2_ACCESS_KEY_ID: z.string().min(1),
  R2_SECRET_ACCESS_KEY: z.string().min(1),
});

const storageSchemas = {
  local: z.discriminatedUnion("STORAGE_DRIVER", [
    z.object({ STORAGE_DRIVER: z.literal("local") }),
    z.object(r2Shape(HTTP_OR_HTTPS)),
  ]),
  production: z.object(r2Shape(HTTPS)),
} satisfies Record<AppEnv, z.ZodType>;

export type R2Config = {
  endpoint: string;
  bucketName: string;
  accessKeyId: string;
  secretAccessKey: string;
};

export type StorageConfig = { driver: "local" } | ({ driver: "r2" } & R2Config);

export function readStorageConfig(env: object): StorageConfig {
  const config = read(storageSchemas[readAppEnv(env)], env);
  if (config.STORAGE_DRIVER === "local") return { driver: "local" };
  return {
    driver: "r2",
    endpoint: config.R2_S3_ENDPOINT,
    bucketName: config.R2_BUCKET_NAME,
    accessKeyId: config.R2_ACCESS_KEY_ID,
    secretAccessKey: config.R2_SECRET_ACCESS_KEY,
  };
}

const hashSecretSchemas = {
  local: z.object({ UPLOADER_HASH_SECRET: optional(z.string()) }),
  production: z.object({
    UPLOADER_HASH_SECRET: z.string().min(HASH_SECRET_MIN_LENGTH),
  }),
} satisfies Record<AppEnv, z.ZodType>;

/** Klucz HMAC, którym skracamy adresy sieci. */
export function readUploaderHashSecret(env: object): string {
  const config = read(hashSecretSchemas[readAppEnv(env)], env);
  return config.UPLOADER_HASH_SECRET ?? LOCAL_HASH_SECRET;
}

const accessSchema = z.object({
  ACCESS_TEAM_DOMAIN: origin(HTTPS, ".cloudflareaccess.com"),
  // Bez nieuzupełnionego `<ACCESS_AUD>` z wrangler.jsonc.
  ACCESS_AUD: z.string().regex(/^[\w-]+$/),
});

/** Cloudflare Access; wymagane zawsze, gdy nie działa lokalny bypass. */
export function readAccessConfig(env: object) {
  const config = read(accessSchema, env);
  return {
    teamDomain: config.ACCESS_TEAM_DOMAIN,
    audience: config.ACCESS_AUD,
  };
}

const appUrlSchemas = {
  local: z.object({ APP_URL: optional(origin(HTTP_OR_HTTPS)) }),
  production: z.object({ APP_URL: origin(HTTPS) }),
} satisfies Record<AppEnv, z.ZodType>;

/** Stały publiczny adres; null tylko lokalnie (adres bierzemy z żądania). */
export function readAppUrl(env: object): string | null {
  return read(appUrlSchemas[readAppEnv(env)], env).APP_URL ?? null;
}

export type CronMode = "report" | "delete";

/** Kasowanie przez crona włącza tylko dokładne `delete`; reszta to sam raport. */
export function readCronMode(env: object): CronMode {
  return (env as { CRON_MODE?: unknown }).CRON_MODE === "delete"
    ? "delete"
    : "report";
}

/** Nazwy wszystkich brakujących albo błędnych zmiennych. */
export function configProblems(env: object): string[] {
  const readers: ((env: object) => unknown)[] = [
    readStorageConfig,
    readUploaderHashSecret,
    readAppUrl,
  ];
  const names: string[] = [];
  try {
    if (readAppEnv(env) === "production") readers.push(readAccessConfig);
  } catch (error) {
    if (error instanceof ConfigError) return error.names;
    throw error;
  }
  for (const reader of readers) {
    try {
      reader(env);
    } catch (error) {
      if (!(error instanceof ConfigError)) throw error;
      names.push(...error.names);
    }
  }
  return names;
}
