import { z } from "zod";
import { idSchema } from "./common";

export const PASSWORD_LENGTH = { min: 6, max: 100 } as const;

/** Jedna postać hasła przy ustawianiu i sprawdzaniu (różne klawiatury). */
export function normalizePassword(password: string): string {
  return password.normalize("NFKC").trim();
}

const tooLong = `Hasło może mieć maksymalnie ${PASSWORD_LENGTH.max} znaków.`;
/** Limit przed normalizacją chroni przed bardzo długimi danymi. */
const rawPassword = z.string().max(1000, tooLong).transform(normalizePassword);

export const setPasswordSchema = z.object({
  id: idSchema,
  password: rawPassword.pipe(
    z
      .string()
      .min(
        PASSWORD_LENGTH.min,
        `Hasło musi mieć co najmniej ${PASSWORD_LENGTH.min} znaków.`,
      )
      .max(PASSWORD_LENGTH.max, tooLong),
  ),
});

/** Hasło wpisywane przez gościa. */
export const accessRequestSchema = z.object({
  password: rawPassword.pipe(
    z.string().min(1, "Wpisz hasło.").max(PASSWORD_LENGTH.max, tooLong),
  ),
});
