const POLISH_CHARS: Record<string, string> = {
  ą: "a",
  ć: "c",
  ę: "e",
  ł: "l",
  ń: "n",
  ó: "o",
  ś: "s",
  ź: "z",
  ż: "z",
};

/** „Zażółć gęślą!” → „zazolc-gesla” (pusty napis, gdy nic nie zostanie). */
export function toAsciiSlug(text: string, maxLength: number): string {
  return text
    .toLowerCase()
    .replace(/[ąćęłńóśźż]/g, (char) => POLISH_CHARS[char] ?? char)
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, maxLength)
    .replace(/-+$/g, "");
}
