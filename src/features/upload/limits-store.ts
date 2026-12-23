/**
 * Limity gościa w otwartej karcie. Pobierane zwykłym `fetch`, nie przez
 * `router.refresh`: nieudany odczyt nie może przeładować strony i skasować
 * kolejki ani wpisywanego tekstu.
 */
import type { GuestLimits } from "@/lib/validation/limits";

export type LimitsStore = ReturnType<typeof createLimitsStore>;

export function createLimitsStore(
  initial: GuestLimits,
  fetchLimits: () => Promise<GuestLimits>,
) {
  let current = initial;
  let request: Promise<GuestLimits> | null = null;
  const listeners = new Set<() => void>();

  const get = () => current;
  const set = (next: GuestLimits) => {
    current = next;
    for (const listener of listeners) listener();
  };
  /** Równoległe wywołania dzielą jedno żądanie; błąd zostawia stare wartości. */
  const refresh = (): Promise<GuestLimits> => {
    request ??= fetchLimits()
      .then(set, () => {})
      .then(get)
      .finally(() => {
        request = null;
      });
    return request;
  };

  return {
    get,
    set,
    refresh,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    /**
     * Odmawia dopiero według świeżo pobranych limitów, bo organizator mógł je
     * właśnie podnieść.
     */
    async check<T>(problem: (limits: GuestLimits) => T | null) {
      return problem(current) === null ? null : problem(await refresh());
    },
  };
}
