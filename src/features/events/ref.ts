/**
 * Link gościa: `/e/<slug>-<token>`. Slug jest tylko kosmetyczny — wydarzenie
 * wyszukujemy po tokenie (ostatni segment po myślniku). Formatu nie zmieniamy,
 * bo wydrukowane kody QR muszą działać (CLAUDE.md).
 */

const TOKEN_ALPHABET = "abcdefghijklmnopqrstuvwxyz0123456789";
export const TOKEN_LENGTH = 10;
const SLUG_MAX_LENGTH = 40;
const FALLBACK_SLUG = "wydarzenie";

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

/** Losowy token [a-z0-9]{10} z bezpiecznego generatora (Web Crypto). */
export function generateToken(): string {
  const limit = 256 - (256 % TOKEN_ALPHABET.length);
  let token = "";
  while (token.length < TOKEN_LENGTH) {
    for (const byte of crypto.getRandomValues(new Uint8Array(16))) {
      // Odrzucamy bajty powyżej wielokrotności alfabetu, żeby nie faworyzować znaków.
      if (byte < limit && token.length < TOKEN_LENGTH) {
        token += TOKEN_ALPHABET[byte % TOKEN_ALPHABET.length];
      }
    }
  }
  return token;
}

/** „30. urodziny Kuby!” → „30-urodziny-kuby”. */
export function slugify(name: string): string {
  const slug = name
    .toLowerCase()
    .replace(/[ąćęłńóśźż]/g, (char) => POLISH_CHARS[char] ?? char)
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, SLUG_MAX_LENGTH)
    .replace(/-+$/g, "");
  return slug || FALLBACK_SLUG;
}

export function eventPath(event: { slug: string; token: string }): string {
  return `/e/${event.slug}-${event.token}`;
}

const TOKEN_PATTERN = new RegExp(`^[a-z0-9]{${TOKEN_LENGTH}}$`);

/** Wyciąga token z segmentu `/e/<slug>-<token>`; null, gdy format jest błędny. */
export function parseEventRef(eventRef: string): string | null {
  const token = eventRef.slice(eventRef.lastIndexOf("-") + 1).toLowerCase();
  return TOKEN_PATTERN.test(token) ? token : null;
}
