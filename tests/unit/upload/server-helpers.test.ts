import { describe, expect, it } from "vitest";
import { isUploadOpen } from "@/features/events/guest";
import { clientIp, hashUploader } from "@/features/upload/server";
import type { EventRecord } from "@/lib/db/schema";
import { originalKey, thumbKey } from "@/lib/storage/keys";

describe("hashUploader", () => {
  it("daje stały skrót SHA-256 bez ujawniania IP, różny dla wydarzeń", async () => {
    const a = await hashUploader("203.0.113.7", "event-1");
    expect(a).toMatch(/^[0-9a-f]{64}$/);
    expect(a).not.toContain("203");
    expect(await hashUploader("203.0.113.7", "event-1")).toBe(a);
    expect(await hashUploader("203.0.113.7", "event-2")).not.toBe(a);
  });
});

describe("clientIp", () => {
  it("bierze IP z Cloudflare, potem z X-Forwarded-For", () => {
    expect(
      clientIp(
        new Request("http://x", { headers: { "cf-connecting-ip": "1.1.1.1" } }),
      ),
    ).toBe("1.1.1.1");
    expect(
      clientIp(
        new Request("http://x", {
          headers: { "x-forwarded-for": "2.2.2.2, 10.0.0.1" },
        }),
      ),
    ).toBe("2.2.2.2");
    expect(clientIp(new Request("http://x"))).toBe("unknown");
  });
});

describe("isUploadOpen", () => {
  const base = { status: "active", uploadClosesAt: null } as EventRecord;

  it("pozwala dodawać tylko w aktywnym wydarzeniu przed zamknięciem", () => {
    expect(isUploadOpen(base)).toBe(true);
    expect(isUploadOpen({ ...base, status: "draft" })).toBe(false);
    expect(isUploadOpen({ ...base, status: "closed" })).toBe(false);
    expect(isUploadOpen({ ...base, uploadClosesAt: 1000 }, 999)).toBe(true);
    expect(isUploadOpen({ ...base, uploadClosesAt: 1000 }, 1000)).toBe(false);
  });
});

describe("klucze storage", () => {
  it("są zgodne z konwencją z CLAUDE.md", () => {
    expect(originalKey("e1", "m1", "video/quicktime")).toBe(
      "events/e1/originals/m1.mov",
    );
    expect(thumbKey("e1", "m1")).toBe("events/e1/thumbs/m1.jpg");
  });
});
