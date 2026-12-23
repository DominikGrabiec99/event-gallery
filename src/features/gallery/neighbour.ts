/**
 * Który plik pokazać w podglądzie, gdy oglądany zniknął: najbliższy sąsiad
 * z poprzedniej listy (najpierw następny), który nadal istnieje.
 */
export function neighbourAfterRemoval(
  previousIds: readonly string[],
  removedId: string,
  currentIds: ReadonlySet<string>,
): string | null {
  const index = previousIds.indexOf(removedId);
  if (index < 0) return null;
  for (let distance = 1; distance < previousIds.length; distance++) {
    for (const id of [
      previousIds[index + distance],
      previousIds[index - distance],
    ]) {
      if (id !== undefined && currentIds.has(id)) return id;
    }
  }
  return null;
}
