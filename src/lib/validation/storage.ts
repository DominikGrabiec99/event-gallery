import { z } from "zod";

/**
 * Klucz obiektu w storage, np. `events/<id>/originals/<mediaId>.jpg`.
 * Tylko bezpieczne znaki, bez `..` i bez wiodącego `/`.
 */
export const storageKeySchema = z
  .string()
  .min(1)
  .max(512)
  .regex(/^[A-Za-z0-9][A-Za-z0-9/_.-]*$/)
  .refine((key) => !key.split("/").includes(".."), {
    message: "Klucz nie może zawierać segmentu '..'",
  });
