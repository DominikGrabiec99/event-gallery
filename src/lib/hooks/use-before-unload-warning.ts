"use client";

import { useEffect } from "react";

/** Ostrzeżenie przeglądarki przed zamknięciem karty, gdy coś jeszcze trwa. */
export function useBeforeUnloadWarning(active: boolean): void {
  useEffect(() => {
    if (!active) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [active]);
}
