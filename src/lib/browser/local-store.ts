/**
 * localStorage, który nie rzuca: gdy jest niedostępny (tryb prywatny, blokada,
 * brak miejsca), wartość żyje w pamięci karty.
 */
const memory = new Map<string, string>();

export function readLocal(key: string): string | null {
  try {
    // Gdy zapis do storage się nie udał, wartość jest tylko w pamięci.
    return window.localStorage.getItem(key) ?? memory.get(key) ?? null;
  } catch {
    return memory.get(key) ?? null;
  }
}

export function writeLocal(key: string, value: string): void {
  memory.set(key, value);
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Brak dostępu do storage — zostaje wartość w pamięci.
    removeStored(key);
  }
}

/** Nieudany zapis nie może zostawić starszej wartości przed tą z pamięci. */
function removeStored(key: string): void {
  try {
    window.localStorage.removeItem(key);
  } catch {
    // Storage niedostępny: nie ma też czego usuwać.
  }
}

export function removeLocal(key: string): void {
  memory.delete(key);
  removeStored(key);
}
