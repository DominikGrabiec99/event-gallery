"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { useVisibleInterval } from "@/lib/hooks/use-visible-interval";

/**
 * Stan moderacji: trwająca akcja i potwierdzenie sukcesu. Lista odświeża się co
 * 15 s, chyba że trwa akcja albo `busy` (zaznaczanie, otwarty podgląd).
 */
export function useModeration(busy: boolean) {
  const router = useRouter();
  const [running, setRunning] = useState(false);
  const [done, setDone] = useState<string | null>(null);

  useVisibleInterval(() => {
    // Bez sieci odświeżenie przeładowałoby stronę na błąd przeglądarki.
    if (!busy && !running && navigator.onLine) router.refresh();
  });

  /** Błąd akcji leci dalej — pokazuje go przycisk, który ją uruchomił. */
  async function act(work: () => Promise<void>, doneMessage: string) {
    setRunning(true);
    setDone(null);
    try {
      await work();
      setDone(doneMessage);
    } finally {
      setRunning(false);
    }
  }

  return { running, done, act };
}
