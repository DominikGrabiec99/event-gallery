import { AdminSessionError, sessionFetch } from "./admin-session";
import type { ApiErrorBody } from "./errors";

const DEFAULT_TIMEOUT_MS = 20_000;
const OFFLINE_MESSAGE = "Brak połączenia z internetem.";

/** Błąd wywołania API z przeglądarki; `status` 0 = brak sieci albo przekroczony czas. */
export class ApiClientError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code?: string,
  ) {
    super(message);
    this.name = "ApiClientError";
  }
}

/** Komunikat z błędu (np. ApiClientError) albo `fallback`, gdy to nie Error. */
export function errorMessage(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback;
}

/**
 * fetch do naszego API z limitem czasu i polskim komunikatem błędu
 * (z odpowiedzi `{ error }` albo `fallbackMessage`).
 */
export async function apiFetch<T>(
  url: string,
  init: RequestInit & { fallbackMessage: string; timeoutMs?: number },
): Promise<T> {
  const {
    fallbackMessage,
    timeoutMs = DEFAULT_TIMEOUT_MS,
    ...requestInit
  } = init;
  let response: Response;
  try {
    response = await sessionFetch(url, {
      ...requestInit,
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (error) {
    if (error instanceof AdminSessionError) throw error;
    throw new ApiClientError(OFFLINE_MESSAGE, 0);
  }
  if (!response.ok) {
    const body = (await response
      .json()
      .catch(() => null)) as ApiErrorBody | null;
    throw new ApiClientError(
      body?.error.message ?? fallbackMessage,
      response.status,
      body?.error.code,
    );
  }
  return response.status === 204
    ? (undefined as T)
    : ((await response.json()) as T);
}

/** Wygodny POST z treścią JSON. */
export function apiPostJson<T>(
  url: string,
  body: unknown,
  options: {
    fallbackMessage: string;
    timeoutMs?: number;
    method?: string;
    headers?: Record<string, string>;
  },
): Promise<T> {
  return apiFetch<T>(url, {
    method: options.method ?? "POST",
    headers: { "content-type": "application/json", ...options.headers },
    body: JSON.stringify(body),
    fallbackMessage: options.fallbackMessage,
    timeoutMs: options.timeoutMs,
  });
}
