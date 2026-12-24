import { z } from "zod";
import { EVENT_STATUSES, EVENT_TYPES } from "@/lib/db/schema";
import { parseWarsawInput } from "@/lib/format/date";
import { idSchema } from "./common";
import { organizerContactSchema } from "./contact";
import { limitFields } from "./limits";

/** Pola wspólne dla tworzenia i ustawień. */
const eventFields = {
  name: z
    .string()
    .trim()
    .min(2, "Nazwa musi mieć co najmniej 2 znaki.")
    .max(80, "Nazwa może mieć maksymalnie 80 znaków."),
  type: z.enum(EVENT_TYPES),
  eventDate: z.iso
    .date("Podaj poprawną datę.")
    .optional()
    .or(z.literal("").transform(() => undefined)),
};

/** Checkbox: przeglądarka wysyła „on” tylko gdy zaznaczony. */
const checkbox = z
  .literal("on")
  .optional()
  .transform((value) => value === "on");

export const createEventSchema = z.object({
  ...eventFields,
  allowDownload: checkbox,
  intent: z.enum(["draft", "active"]),
});

export type CreateEventInput = z.infer<typeof createEventSchema>;

const RETENTION_MONTHS = { min: 1, max: 36 } as const;

const retentionMessage = `Podaj liczbę miesięcy od ${RETENTION_MONTHS.min} do ${RETENTION_MONTHS.max}.`;

export const retentionMonthsSchema = z.coerce
  .number(retentionMessage)
  .int(retentionMessage)
  .min(RETENTION_MONTHS.min, retentionMessage)
  .max(RETENTION_MONTHS.max, retentionMessage);

const settingsShape = z.object({
  id: idSchema,
  ...eventFields,
  status: z.enum(EVENT_STATUSES),
  /** `datetime-local` w czasie polskim; puste = bez terminu. */
  uploadClosesAt: z
    .string()
    .refine(
      (value) =>
        value === "" ||
        (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value) &&
          !Number.isNaN(parseWarsawInput(value))),
      "Podaj datę i godzinę.",
    )
    .transform((value) => (value ? parseWarsawInput(value) : null)),
  allowDownload: checkbox,
  requireApproval: checkbox,
  showAuthor: checkbox,
  guestbookEnabled: checkbox,
  retentionMonths: retentionMonthsSchema,
  organizerContact: organizerContactSchema,
  ...limitFields,
});

export const eventSettingsSchema = settingsShape.refine(
  (input) => input.uploadsPerNetworkHour >= input.uploadsPerGuestHour,
  {
    path: ["uploadsPerNetworkHour"],
    message: "Limit sieci nie może być niższy niż limit na gościa.",
  },
);

export type EventSettings = z.infer<typeof eventSettingsSchema>;

/** Usunięcie wydarzenia: identyfikator i przepisana nazwa. */
export const deleteEventSchema = z.object({
  id: idSchema,
  name: z.string().trim().min(1, "Przepisz nazwę wydarzenia."),
});

export type DeleteEventInput = z.infer<typeof deleteEventSchema>;

const comparableName = (name: string) =>
  name.normalize("NFKC").replace(/\s+/g, " ").trim().toLocaleLowerCase("pl-PL");

/** Czy przepisana nazwa to nazwa wydarzenia (bez wielkości liter i spacji). */
export function sameEventName(typed: string, name: string): boolean {
  return comparableName(typed) === comparableName(name);
}

/** Numer strony listy wydarzeń z adresu; wszystko inne to pierwsza. */
export const listPageSchema = z.coerce.number().int().positive().catch(1);
