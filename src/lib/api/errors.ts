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
