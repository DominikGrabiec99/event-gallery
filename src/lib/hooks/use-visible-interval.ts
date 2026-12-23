"use client";

import { useEffect, useEffectEvent } from "react";

const REFRESH_INTERVAL_MS = 15_000;

/** Wywołuje `callback` co `ms` i po powrocie do karty — tylko, gdy jest widoczna. */
export function useVisibleInterval(
  callback: () => void,
  ms = REFRESH_INTERVAL_MS,
) {
  const onTick = useEffectEvent(callback);
  useEffect(() => {
    const tick = () => {
      if (document.visibilityState === "visible") onTick();
    };
    const interval = setInterval(tick, ms);
    document.addEventListener("visibilitychange", tick);
    return () => {
      clearInterval(interval);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [ms]);
}
