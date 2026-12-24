"use client";

import { useState } from "react";

/**
 * Dla okna otwieranego bez `DialogTrigger`: po zamknięciu fokus wraca na
 * element, który był aktywny przy otwarciu. Wynik to `onCloseAutoFocus`.
 */
export function useReturnFocus(): (event: Event) => void {
  const [opener] = useState(() =>
    typeof document === "undefined" ? null : document.activeElement,
  );
  return (event) => {
    if (!(opener instanceof HTMLElement) || !opener.isConnected) return;
    event.preventDefault();
    opener.focus();
  };
}
