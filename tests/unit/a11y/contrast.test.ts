/** Kontrast tokenów (WCAG 2.x): teksty min. 4.5:1, ramki pól i fokus 3:1. */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const css = readFileSync("src/styles/tokens.css", "utf8");

/** Kolory bloku o danym selektorze. */
function tokens(selector: string): Record<string, string> {
  const block = css.split(`${selector} {`)[1].split("}")[0];
  return Object.fromEntries(
    [...block.matchAll(/--([\w-]+): (#[0-9a-f]{6});/g)].map((match) => [
      match[1],
      match[2],
    ]),
  );
}

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((start) => {
    const value = parseInt(hex.slice(start, start + 2), 16) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
}

const light = tokens(":root");
const SURFACES = ["background", "muted", "secondary"] as const;

describe("kontrast", () => {
  it.each(SURFACES)("tekst i tekst drugorzędny na %s", (surface) => {
    for (const text of ["foreground", "muted-foreground", "destructive"]) {
      expect(contrast(light[text], light[surface]), text).toBeGreaterThan(4.5);
    }
  });

  it("tekst na kolorze marki i błędu", () => {
    for (const background of ["primary", "destructive"]) {
      expect(
        contrast(light["primary-foreground"], light[background]),
      ).toBeGreaterThan(4.5);
    }
  });

  it.each(SURFACES)("ramka pola i fokus na %s", (surface) => {
    expect(contrast(light.input, light[surface])).toBeGreaterThan(3);
    expect(contrast(light.ring, light[surface])).toBeGreaterThan(3);
  });

  it("fokus na ciemnym podglądzie (neutral-950)", () => {
    const dark = tokens('[data-surface="dark"]');
    expect(contrast(dark.ring, "#0a0a0a")).toBeGreaterThan(3);
  });
});
