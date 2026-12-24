"use client";

import { useEffect, useRef } from "react";
import { useAsyncAction } from "./use-async-action";

/**
 * Długa operacja serwera w porcjach: woła `step`, aż zwróci `done`. Po błędzie
 * albo przerwaniu `run` można po prostu wywołać jeszcze raz, więc każda porcja
 * musi być bezpieczna do powtórzenia.
 */
export function useSteppedAction(step: () => Promise<{ done: boolean }>) {
  const { busy, error, run } = useAsyncAction();
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  return {
    running: busy,
    error,
    /** true, gdy operacja doszła do końca. */
    async run(): Promise<boolean> {
      let finished = false;
      await run(async () => {
        // Wyjście ze strony kończy pętlę po bieżącej porcji.
        while (!finished && mounted.current) {
          finished = (await step()).done;
        }
      });
      return finished;
    },
  };
}
