import { z } from "zod";
import { EVENT_STATUSES, EVENT_TYPES } from "@/lib/db/schema";
import { parseWarsawInput } from "@/lib/format/date";
import { idSchema } from "./common";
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
