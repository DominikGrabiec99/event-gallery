"use client";

import { useEffect, useEffectEvent, useRef, useState } from "react";
import { neighbourAfterRemoval } from "./neighbour";

const NOTICE_MS = 6_000;
const GONE_MESSAGE = "Ten plik nie jest już dostępny";

/**
 * Oglądany plik zniknął z listy (usunięcie, ukrycie): przejście do sąsiada albo
 * zamknięcie podglądu (`moveTo(null)`). `expectRemoval` wycisza komunikat, gdy
 * zniknięcie wynika z akcji oglądającego.
 */
export function useViewerFallback(
  items: readonly { id: string }[],
  viewerId: string | null,
  moveTo: (id: string | null) => void,
) {
  const previousIds = useRef(items.map((item) => item.id));
  const expected = useRef<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const check = useEffectEvent((current: readonly { id: string }[]) => {
    const before = previousIds.current;
    const ids = current.map((item) => item.id);
    previousIds.current = ids;
    const present = new Set(ids);
    // Plik spoza wczytanej listy (link do starszego) zostawiamy w spokoju.
    if (!viewerId || present.has(viewerId) || !before.includes(viewerId))
      return;
    if (expected.current !== viewerId) setNotice(GONE_MESSAGE);
    expected.current = null;
    moveTo(neighbourAfterRemoval(before, viewerId, present));
  });

  useEffect(() => {
    check(items);
  }, [items]);

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(null), NOTICE_MS);
    return () => clearTimeout(timer);
  }, [notice]);

  return {
    notice,
    async expectRemoval(id: string, action: () => Promise<void>) {
      expected.current = id;
      try {
        await action();
      } catch (error) {
        // Akcja się nie udała: późniejsze zniknięcie to już cudza zmiana.
        expected.current = null;
        throw error;
      }
    },
  };
}
