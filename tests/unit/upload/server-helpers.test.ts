import { describe, expect, it } from "vitest";
import { isUploadOpen } from "@/features/events/guest";
import { clientIp, hashNetwork } from "@/lib/api/network";
import type { EventRecord } from "@/lib/db/schema";
import {
  eventPrefix,
  mediaObjectKeys,
  originalKey,
  thumbKey,
} from "@/lib/storage/keys";

describe("hashNetwork", () => {
  const hash = (ip: string, eventId = "event-1", secret = "sekret") =>
    hashNetwork(ip, eventId, secret);

  it("daje stały skrót HMAC bez ujawniania IP, różny dla wydarzeń i sekretów", async () => {
    const a = await hash("203.0.113.7");
    expect(a).toMatch(/^[0-9a-f]{64}$/);
    expect(a).not.toContain("203");
    expect(await hash("203.0.113.7")).toBe(a);
    expect(await hash("203.0.113.7", "event-2")).not.toBe(a);
    expect(await hash("203.0.113.7", "event-1", "inny")).not.toBe(a);
    expect(await hash("203.0.113.8")).not.toBe(a);
  });

  it("skraca IPv6 do /64", async () => {
    const a = await hash("2001:db8:1:2:aaaa:bbbb:cccc:dddd");
    expect(await hash("2001:0DB8:0001:0002::1")).toBe(a);
    expect(await hash("2001:db8:1:2::")).toBe(a);
    expect(await hash("2001:db8:1:3::1")).not.toBe(a);
    expect(await hash("2001:db8::1")).toBe(await hash("2001:db8:0:0:9::"));
  });

  it("IPv4 w zapisie IPv6 to ten sam adres, nie wspólna sieć", async () => {
    expect(await hash("::ffff:203.0.113.7")).toBe(await hash("203.0.113.7"));
    expect(await hash("::ffff:cb00:7107")).toBe(await hash("203.0.113.7"));
    expect(await hash("::ffff:203.0.113.8")).not.toBe(
      await hash("::ffff:203.0.113.7"),
    );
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

  it("prefiks wydarzenia powstaje tylko z identyfikatora", () => {
    const id = "7c9e6679-7425-40de-944b-e07fc1f90ae7";
    expect(eventPrefix(id)).toBe(`events/${id}/`);
    for (const wrong of ["", ".", "e1", `${id}/..`, `${id}/originals`]) {
      expect(() => eventPrefix(wrong)).toThrow();
    }
  });

  it("obiekty pliku obejmują miniaturę także bez thumbKey", () => {
    const record = {
      id: "m1",
      eventId: "e1",
      originalKey: "events/e1/originals/m1.jpg",
      thumbKey: null,
    };
    const keys = [record.originalKey, "events/e1/thumbs/m1.jpg"];
    expect(mediaObjectKeys(record)).toEqual(keys);
    expect(mediaObjectKeys({ ...record, thumbKey: keys[1] })).toEqual(keys);
  });
});
