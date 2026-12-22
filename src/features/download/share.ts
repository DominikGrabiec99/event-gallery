export type ShareResult =
  /** `busy` = arkusz już jest otwarty; wynik ignorujemy. */
  "saved" | "cancelled" | "needs-gesture" | "unsupported" | "busy";

/**
 * Otwiera systemowy arkusz („Zapisz w Zdjęciach”). `share` musi zostać wywołane
 * synchronicznie w obsłudze kliknięcia, więc przed nim nie ma żadnego `await`.
 */
export function shareFiles(
  files: File[],
  target: Pick<Navigator, "share" | "canShare"> = navigator,
): Promise<ShareResult> {
  const fail = (error: unknown): ShareResult => {
    const name = (error as Error).name;
    if (name === "AbortError") return "cancelled";
    if (name === "InvalidStateError") return "busy";
    return name === "NotAllowedError" ? "needs-gesture" : "unsupported";
  };
  try {
    if (!target.canShare({ files })) return Promise.resolve("unsupported");
    return target.share({ files }).then(() => "saved" as const, fail);
  } catch (error) {
    return Promise.resolve(fail(error));
  }
}

/**
 * `shareFiles` bez ponownego wejścia: drugie tapnięcie przed zamknięciem arkusza
 * zwraca null. Blokada zakładana synchronicznie, więc gest użytkownika zostaje.
 */
export function createSharer() {
  let sharing = false;
  return (...args: Parameters<typeof shareFiles>) => {
    if (sharing) return null;
    sharing = true;
    return shareFiles(...args).finally(() => {
      sharing = false;
    });
  };
}
