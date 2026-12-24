/** Kontakt do organizatora pokazywany gościom: e-mail albo telefon. */
import { z } from "zod";

const MAX_LENGTH = 100;
const MIN_PHONE_DIGITS = 9;
const INVALID = "Podaj adres e-mail albo numer telefonu (min. 9 cyfr).";

const isEmail = (value: string) => z.email().safeParse(value).success;

const isPhone = (value: string) =>
  /^\+?[\d -]+$/.test(value) &&
  value.replace(/\D/g, "").length >= MIN_PHONE_DIGITS;

/** Puste pole = brak kontaktu (null). */
export const organizerContactSchema = z
  .string()
  // Wklejony numer bywa z twardymi spacjami.
  .transform((value) => value.replace(/\s+/g, " ").trim())
  .pipe(
    z
      .string()
      .max(MAX_LENGTH, `Kontakt może mieć maksymalnie ${MAX_LENGTH} znaków.`)
      .refine(
        (value) =>
          value === "" ||
          (value.includes("@") ? isEmail(value) : isPhone(value)),
        INVALID,
      ),
  )
  .transform((value) => value || null);

/** Adres linku dla zapisanego (zwalidowanego) kontaktu. */
export function contactHref(contact: string): string {
  return contact.includes("@")
    ? `mailto:${contact}`
    : `tel:${contact.replace(/[ -]/g, "")}`;
}
