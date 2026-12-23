/**
 * Treść wpisów, których załącznik jeszcze się wysyła (tylko w tej karcie
 * przeglądarki) — żeby autor od razu widział swój wpis na liście.
 */
const drafts = new Map<string, { guestName: string; body: string }>();

export function rememberDraft(
  wishId: string,
  draft: { guestName: string; body: string },
) {
  drafts.set(wishId, draft);
}

export function getDraft(wishId: string) {
  return drafts.get(wishId);
}

type UnsentWish = { body: string; file: File | null };

/**
 * Niewysłany formularz wpisu (osobno dla wydarzenia, tylko w pamięci karty):
 * przetrwa np. ekran hasła włączonego w trakcie pisania.
 */
const unsent = new Map<string, UnsentWish>();

export function keepUnsentWish(token: string, wish: UnsentWish) {
  unsent.set(token, wish);
}

export function getUnsentWish(token: string): UnsentWish {
  return unsent.get(token) ?? { body: "", file: null };
}

export function clearUnsentWish(token: string) {
  unsent.delete(token);
}
