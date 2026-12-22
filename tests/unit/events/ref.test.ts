import { describe, expect, it } from "vitest";
import {
  eventPath,
  generateToken,
  parseEventRef,
  slugify,
  TOKEN_LENGTH,
} from "@/features/events/ref";

describe("generateToken", () => {
  it("zwraca 10 znaków [a-z0-9]", () => {
    for (let i = 0; i < 50; i++) {
      expect(generateToken()).toMatch(
        new RegExp(`^[a-z0-9]{${TOKEN_LENGTH}}$`),
      );
    }
  });

  it("generuje różne tokeny", () => {
    const tokens = new Set(Array.from({ length: 200 }, generateToken));
    expect(tokens.size).toBe(200);
  });
});

describe("slugify", () => {
  it.each([
    ["30. urodziny Kuby!", "30-urodziny-kuby"],
    ["Wesele Ani & Łukasza", "wesele-ani-lukasza"],
    ["Źdźbło żółć ĄĘ", "zdzblo-zolc-ae"],
    ["Café déjà vu", "cafe-deja-vu"],
    ["  --  ", "wydarzenie"],
    ["!!!", "wydarzenie"],
  ])("%j → %j", (name, slug) => {
    expect(slugify(name)).toBe(slug);
  });

  it("skraca długie nazwy bez myślnika na końcu", () => {
    const slug = slugify(
      "Bardzo długa nazwa wydarzenia rodzinnego w pięknym miejscu",
    );
    expect(slug.length).toBeLessThanOrEqual(40);
    expect(slug.endsWith("-")).toBe(false);
  });
});

describe("eventPath / parseEventRef", () => {
  it("buduje link /e/<slug>-<token> i odczytuje z niego token", () => {
    const path = eventPath({ slug: "wesele-ani", token: "abc123xyz0" });
    expect(path).toBe("/e/wesele-ani-abc123xyz0");
    expect(parseEventRef("wesele-ani-abc123xyz0")).toBe("abc123xyz0");
  });

  it("ignoruje slug — liczy się tylko token", () => {
    expect(parseEventRef("inna-nazwa-abc123xyz0")).toBe("abc123xyz0");
    expect(parseEventRef("abc123xyz0")).toBe("abc123xyz0");
  });

  it("akceptuje token pisany wielkimi literami (np. przepisany ręcznie)", () => {
    expect(parseEventRef("wesele-ABC123XYZ0")).toBe("abc123xyz0");
  });

  it.each([
    "wesele",
    "wesele-abc",
    "wesele-abc123xyz0extra",
    "wesele-abc123xyz!",
  ])("odrzuca %j", (ref) => {
    expect(parseEventRef(ref)).toBeNull();
  });
});
