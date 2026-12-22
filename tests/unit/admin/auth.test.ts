import { beforeEach, describe, expect, it, vi } from "vitest";

const env: { ADMIN_DEV_BYPASS?: string } = {};
let requestHeaders = new Headers();

vi.mock("@/lib/cloudflare/env", () => ({ getEnv: () => env }));
vi.mock("next/headers", () => ({ headers: async () => requestHeaders }));
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
}));

const { requireAdmin } = await import("@/features/admin/auth");

describe("requireAdmin", () => {
  beforeEach(() => {
    delete env.ADMIN_DEV_BYPASS;
    requestHeaders = new Headers();
  });

  it("wpuszcza lokalnie z ADMIN_DEV_BYPASS=1", async () => {
    env.ADMIN_DEV_BYPASS = "1";
    await expect(requireAdmin()).resolves.toBeUndefined();
  });

  it("wpuszcza żądanie z nagłówkiem Cloudflare Access", async () => {
    requestHeaders = new Headers({ "cf-access-jwt-assertion": "jwt" });
    await expect(requireAdmin()).resolves.toBeUndefined();
  });

  it("zwraca 404 bez bypassu i bez Cloudflare Access", async () => {
    await expect(requireAdmin()).rejects.toThrow("NEXT_NOT_FOUND");
  });

  it("nie traktuje innej wartości bypassu jako zgody", async () => {
    env.ADMIN_DEV_BYPASS = "true";
    await expect(requireAdmin()).rejects.toThrow("NEXT_NOT_FOUND");
  });
});
