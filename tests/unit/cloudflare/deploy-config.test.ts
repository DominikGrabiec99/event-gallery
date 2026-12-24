/** `wrangler.jsonc` i `r2-cors.json`: to, co trafi na produkcję. */
import { readFileSync } from "node:fs";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { configProblems, readCronMode } from "@/lib/cloudflare/config";
import { PRODUCTION_ENV } from "../../helpers/env";

const read = (file: string) =>
  ts.parseConfigFileTextToJson(
    file,
    readFileSync(new URL(`../../../${file}`, import.meta.url), "utf8"),
  ).config;

const config = read("wrangler.jsonc");
const production = config.env.production;
const vars: Record<string, string> = production.vars;
const secrets: string[] = production.secrets.required;

/** Zmienne tak, jak po uzupełnieniu pól `<…>` i ustawieniu sekretów. */
const filled = {
  ...Object.fromEntries(
    Object.entries(vars).map(([name, value]) => [
      name,
      value
        .replace("<ACCOUNT_ID>", "abc123")
        .replace("<TEAM>", "team")
        .replace("<ACCESS_AUD>", "abc123"),
    ]),
  ),
  ...Object.fromEntries(
    secrets.map((name) => [
      name,
      PRODUCTION_ENV[name as keyof typeof PRODUCTION_ENV],
    ]),
  ),
};

describe("env.production", () => {
  it("po uzupełnieniu daje komplet konfiguracji", () => {
    expect(configProblems(filled)).toEqual([]);
    // Start w `report`; `delete` włącza się świadomie (docs/DEPLOY.md).
    expect(["report", "delete"]).toContain(vars.CRON_MODE);
    expect(readCronMode(filled)).toBe(vars.CRON_MODE);
    expect(vars.APP_ENV).toBe("production");
    expect(vars.APP_URL).toBe(`https://${production.routes[0].pattern}`);
  });

  it.each([
    ["R2_S3_ENDPOINT", "https://<ACCOUNT_ID>.eu.r2.cloudflarestorage.com"],
    ["ACCESS_TEAM_DOMAIN", "https://<TEAM>.cloudflareaccess.com"],
    ["ACCESS_AUD", "<ACCESS_AUD>"],
  ])("z nieuzupełnionym %s aplikacja jest zamknięta", (name, placeholder) => {
    expect(configProblems({ ...filled, [name]: placeholder })).toContain(name);
  });

  it("nie ma sekretów w pliku ani trybów lokalnych", () => {
    for (const name of secrets) expect(vars).not.toHaveProperty(name);
    expect(vars).not.toHaveProperty("ADMIN_DEV_BYPASS");
    expect(config.vars).toBeUndefined();
  });

  it("zasoby w UE, bez bocznych adresów i bez adresów w logach", () => {
    expect(production.d1_databases[0].jurisdiction).toBe("eu");
    expect(production.r2_buckets[0]).toMatchObject({
      jurisdiction: "eu",
      bucket_name: vars.R2_BUCKET_NAME,
    });
    expect(vars.R2_S3_ENDPOINT).toContain(".eu.r2.cloudflarestorage.com");
    for (const level of [config, production]) {
      expect(level.workers_dev).toBe(false);
      expect(level.preview_urls).toBe(false);
    }
    expect(production.observability.logs.invocation_logs).toBe(false);
    expect(production.triggers.crons).toHaveLength(1);
    // Raz na dobę: konkretna minuta i godzina.
    expect(production.triggers.crons[0]).toMatch(/^\d+ \d+ \* \* \*$/);
  });

  it("Worker odwołuje się do siebie pod własną nazwą", () => {
    for (const level of [config, production]) {
      expect(level.services[0].service).toBe(level.name);
    }
    expect(production.name).not.toBe(config.name);
    expect(config.main).toBe("src/worker.ts");
  });

  it("CORS bucketu: tylko domena aplikacji i to, czego używa przeglądarka", () => {
    expect(read("r2-cors.json").rules).toEqual([
      {
        allowed: {
          origins: [vars.APP_URL],
          methods: ["PUT", "GET", "HEAD"],
          headers: ["content-type"],
        },
        exposeHeaders: ["Content-Length", "ETag"],
        maxAgeSeconds: 3600,
      },
    ]);
  });
});
