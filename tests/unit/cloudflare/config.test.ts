import { describe, expect, it } from "vitest";
import {
  ConfigError,
  configProblems,
  readAccessConfig,
  readAppEnv,
  readAppUrl,
  readCronMode,
  readStorageConfig,
  readUploaderHashSecret,
} from "@/lib/cloudflare/config";
import { LOCAL_ENV, PRODUCTION_ENV } from "../../helpers/env";

describe("APP_ENV", () => {
  it.each([undefined, "", "prod", "Local", "development", "production "])(
    "%j zamyka dostęp z podpowiedzią",
    (value) => {
      const env = { ...PRODUCTION_ENV, APP_ENV: value };
      expect(() => readAppEnv(env)).toThrow("skopiuj .dev.vars.example");
      expect(() => readStorageConfig(env)).toThrow(ConfigError);
      expect(() => readUploaderHashSecret(env)).toThrow(ConfigError);
      expect(() => readAppUrl(env)).toThrow(ConfigError);
      expect(configProblems(env)).toEqual(["APP_ENV"]);
    },
  );
});

describe("komplet konfiguracji", () => {
  it("produkcja i środowisko lokalne bez braków", () => {
    expect(configProblems(PRODUCTION_ENV)).toEqual([]);
    expect(configProblems(LOCAL_ENV)).toEqual([]);
  });

  it.each(Object.keys(PRODUCTION_ENV).filter((name) => name !== "APP_ENV"))(
    "produkcja bez %s",
    (name) => {
      expect(configProblems({ ...PRODUCTION_ENV, [name]: undefined })).toEqual([
        name,
      ]);
    },
  );

  it.each([
    ["STORAGE_DRIVER", "local"],
    ["STORAGE_DRIVER", "R2"],
    ["R2_S3_ENDPOINT", "http://account.r2.cloudflarestorage.com"],
    ["R2_S3_ENDPOINT", "https://account.r2.cloudflarestorage.com/bucket"],
    ["R2_BUCKET_NAME", "a/b"],
    ["UPLOADER_HASH_SECRET", "za-krotki"],
    ["ACCESS_TEAM_DOMAIN", "https://cloudflareaccess.com.evil.example"],
    ["ACCESS_TEAM_DOMAIN", "http://team.cloudflareaccess.com"],
    ["ACCESS_TEAM_DOMAIN", "https://team.cloudflareaccess.com/path"],
    ["APP_URL", "http://zdjecia.example.com"],
    ["APP_URL", "zdjecia.example.com"],
  ])("produkcja odrzuca %s=%s", (name, value) => {
    expect(configProblems({ ...PRODUCTION_ENV, [name]: value })).toEqual([
      name,
    ]);
  });

  it("błąd niesie nazwy, nigdy wartości", () => {
    const env = { ...PRODUCTION_ENV, UPLOADER_HASH_SECRET: "tajne" };
    expect(() => readUploaderHashSecret(env)).toThrow(/UPLOADER_HASH_SECRET/);
    expect(() => readUploaderHashSecret(env)).not.toThrow(/tajne/);
  });
});

describe("wartości", () => {
  it("lokalnie sekret i adres są opcjonalne", () => {
    expect(readUploaderHashSecret(LOCAL_ENV).length).toBeGreaterThanOrEqual(32);
    expect(readAppUrl({ ...LOCAL_ENV, APP_URL: "" })).toBeNull();
    expect(
      readAppUrl({ ...LOCAL_ENV, APP_URL: "http://192.168.0.10:3000/" }),
    ).toBe("http://192.168.0.10:3000");
  });

  it("lokalnie r2 wymaga kompletu zmiennych, a http wolno", () => {
    const env = { ...PRODUCTION_ENV, APP_ENV: "local" };
    expect(
      readStorageConfig({
        ...env,
        R2_S3_ENDPOINT: "http://127.0.0.1:3000",
      }),
    ).toMatchObject({ driver: "r2", endpoint: "http://127.0.0.1:3000" });
    expect(() => readStorageConfig({ ...env, R2_ACCESS_KEY_ID: "" })).toThrow(
      ConfigError,
    );
    expect(() => readStorageConfig({ APP_ENV: "local" })).toThrow(ConfigError);
  });

  it("Access: domena bez końcowego ukośnika jako issuer", () => {
    expect(
      readAccessConfig({
        ...PRODUCTION_ENV,
        ACCESS_TEAM_DOMAIN: "https://team.cloudflareaccess.com/",
      }),
    ).toEqual({
      teamDomain: "https://team.cloudflareaccess.com",
      audience: "test-audience",
    });
  });
});

describe("CRON_MODE", () => {
  it.each([undefined, "", "report", "Delete", "delete ", "usun", 1, true])(
    "%j to sam raport",
    (value) => {
      expect(readCronMode({ CRON_MODE: value })).toBe("report");
    },
  );

  it("kasuje tylko przy `delete`", () => {
    expect(readCronMode({ CRON_MODE: "delete" })).toBe("delete");
  });
});
