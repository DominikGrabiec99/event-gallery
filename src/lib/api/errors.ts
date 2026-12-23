export type ApiErrorBody = {
  error: { code: string; message: string; field?: string };
};

/** Odpowiedź błędu w formacie wspólnym dla całego API (CLAUDE.md). */
export function apiError(
  status: number,
  code: string,
  message: string,
  field?: string,
): Response {
  const body: ApiErrorBody = {
    error: field ? { code, message, field } : { code, message },
  };
  return Response.json(body, { status });
}

/** Wspólna odpowiedź, gdy nie udało się usunąć plików (rekordy zostają). */
export function deleteFailed(message: string): Response {
  return apiError(500, "DELETE_FAILED", message);
}

/** Wspólna odpowiedź, gdy plik nie istnieje albo nie należy do gościa. */
export function mediaNotFound(): Response {
  return apiError(404, "MEDIA_NOT_FOUND", "Nie znaleziono pliku.");
}
