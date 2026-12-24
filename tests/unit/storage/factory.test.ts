import { describe, expect, it, vi } from "vitest";
import { LocalStorageAdapter } from "@/lib/storage/local";
import { R2PresignedStorageAdapter } from "@/lib/storage/r2";
import { createStorage } from "@/lib/storage/factory";
import { LOCAL_ENV, PRODUCTION_ENV } from "../../helpers/env";

const state = vi.hoisted(() => ({ env: {} as Record<string, unknown> }));
vi.mock("@/lib/cloudflare/env", () => ({ getEnv: () => state.env }));
const { getLocalBucket } = await import("@/lib/storage");

const env = (vars: object) => vars as unknown as CloudflareEnv;

describe("createStorage", () => {
  it("wybiera adapter według konfiguracji", () => {
    expect(createStorage(env(LOCAL_ENV))).toBeInstanceOf(LocalStorageAdapter);
    expect(createStorage(env(PRODUCTION_ENV))).toBeInstanceOf(
      R2PresignedStorageAdapter,
    );
  });

  it.each([
    { APP_ENV: "local" },
    { APP_ENV: "local", STORAGE_DRIVER: "s3" },
    { APP_ENV: "production", STORAGE_DRIVER: "local" },
    { STORAGE_DRIVER: "local" },
  ])("rzuca dla %j", (vars) => {
    expect(() => createStorage(env(vars))).toThrow();
  });
});

describe("getLocalBucket (dev-storage)", () => {
  const MEDIA = {};
  const bucketFor = (vars: object, host: string | null) => {
    state.env = { ...vars, MEDIA };
    return getLocalBucket(host);
  };

  it("lokalnie, także z telefonu w sieci domowej", () => {
    expect(bucketFor(LOCAL_ENV, "localhost:3000")).toBe(MEDIA);
    expect(bucketFor(LOCAL_ENV, "192.168.0.10:3000")).toBe(MEDIA);
  });

  it.each([
    ["publiczny adres", LOCAL_ENV, "zdjecia.example.com"],
    ["brak hosta", LOCAL_ENV, null],
    ["produkcja", { ...LOCAL_ENV, APP_ENV: "production" }, "localhost"],
    ["produkcja r2", PRODUCTION_ENV, "localhost"],
    ["lokalnie r2", { ...PRODUCTION_ENV, APP_ENV: "local" }, "localhost"],
    ["brak APP_ENV", { STORAGE_DRIVER: "local" }, "localhost"],
  ])("wyłączony: %s", (_name, vars, host) => {
    expect(bucketFor(vars, host)).toBeNull();
  });
});
