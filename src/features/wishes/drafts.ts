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
