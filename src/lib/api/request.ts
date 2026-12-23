import type { z } from "zod";
import { apiError } from "./errors";

/** Czyta i waliduje JSON z żądania; przy błędzie zwraca gotową odpowiedź 400. */
export async function parseJsonBody<T extends z.ZodType>(
  request: Request,
  schema: T,
): Promise<z.infer<T> | Response> {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return apiError(400, "INVALID_JSON", "Nieprawidłowe dane żądania.");
  }
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return apiError(
      400,
      "VALIDATION_ERROR",
      "Nieprawidłowe dane.",
      issue?.path.join(".") || undefined,
    );
  }
  return parsed.data;
}

/** Waliduje parametry adresu; przy błędzie zwraca gotową odpowiedź 400. */
export function parseSearchParams<T extends z.ZodType>(
  request: Request,
  schema: T,
): z.infer<T> | Response {
  const parsed = schema.safeParse(
    Object.fromEntries(new URL(request.url).searchParams),
  );
  return parsed.success
    ? parsed.data
    : apiError(400, "VALIDATION_ERROR", "Nieprawidłowe parametry.");
}
