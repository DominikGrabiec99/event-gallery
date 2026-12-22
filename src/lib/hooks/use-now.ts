"use client";

import { useEffect, useState } from "react";

/** Bieżący czas odświeżany co `intervalMs` (np. do wygaszania przycisków po 15 min). */
export function useNow(intervalMs = 30_000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(timer);
  }, [intervalMs]);
  return now;
}
