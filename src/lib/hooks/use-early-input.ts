import { useEffectEvent, useLayoutEffect, useRef } from "react";

/**
 * Pole wypełnione, zanim wczytały się skrypty (wolne łącze): `onChange` jeszcze
 * nie działał, więc `adopt` dostaje element zaraz po hydratacji, zanim kolejny
 * render nadpisze wpisaną wartość stanem z serwera.
 */
export function useEarlyInput<T extends HTMLElement>(
  adopt: (element: T) => void,
) {
  const ref = useRef<T>(null);
  const onReady = useEffectEvent(adopt);
  useLayoutEffect(() => {
    if (ref.current) onReady(ref.current);
  }, []);
  return ref;
}
