import { useSyncExternalStore } from "react";

const noopSubscribe = () => () => {};

/** Wartość znana dopiero w przeglądarce; na serwerze i przy hydratacji `serverValue`. */
export function useClientValue<T>(read: () => T, serverValue: T): T {
  return useSyncExternalStore(noopSubscribe, read, () => serverValue);
}
