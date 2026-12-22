"use client";

import { useState } from "react";
import { errorMessage } from "@/lib/api/client";

const FALLBACK_MESSAGE = "Coś poszło nie tak. Spróbuj ponownie.";

/** Stany akcji asynchronicznej: `busy` w trakcie, `error` po niepowodzeniu. */
export function useAsyncAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  /** Zwraca true, gdy akcja się udała. */
  async function run(action: () => Promise<void>): Promise<boolean> {
    setBusy(true);
    setError(null);
    try {
      await action();
      return true;
    } catch (actionError) {
      setError(errorMessage(actionError, FALLBACK_MESSAGE));
      return false;
    } finally {
      setBusy(false);
    }
  }

  return { busy, error, setError, run };
}
