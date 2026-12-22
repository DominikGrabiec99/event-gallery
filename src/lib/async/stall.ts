/** Po tylu milisekundach bez postępu uznajemy transfer za zawieszony. */
const STALL_TIMEOUT_MS = 45_000;

/** Strażnik braku postępu: `onStall`, gdy przez długi czas nie ma `reset()`. */
export function createStallGuard(onStall: () => void) {
  let timer = setTimeout(onStall, STALL_TIMEOUT_MS);
  const clear = () => clearTimeout(timer);
  return {
    reset() {
      clear();
      timer = setTimeout(onStall, STALL_TIMEOUT_MS);
    },
    clear,
  };
}
