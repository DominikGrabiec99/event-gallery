/** Czeka `ms`; przerwane sygnałem odrzuca obietnicę jego powodem. */
export function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(signal.reason);
    const onAbort = () => {
      clearTimeout(timer);
      reject(signal?.reason);
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

/** Brak sieci (0), przekroczony czas, limit i błędy serwera warto ponowić. */
export function isRetryableStatus(status: number): boolean {
  return status === 0 || status === 408 || status === 429 || status >= 500;
}

/** Powtarza `run` po kolejnych odstępach, dopóki błąd kwalifikuje się do ponowienia. */
export async function retryWithBackoff<T>(
  run: () => Promise<T>,
  options: {
    delaysMs: readonly number[];
    shouldRetry(error: unknown): boolean;
    signal?: AbortSignal;
    wait?: typeof sleep;
  },
): Promise<T> {
  const { delaysMs, shouldRetry, signal, wait = sleep } = options;
  for (let attempt = 0; ; attempt++) {
    try {
      return await run();
    } catch (error) {
      const delay = delaysMs[attempt];
      if (delay === undefined || signal?.aborted || !shouldRetry(error)) {
        throw error;
      }
      await wait(delay, signal);
    }
  }
}
