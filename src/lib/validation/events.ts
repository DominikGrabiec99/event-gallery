import { z } from "zod";
import { EVENT_STATUSES, EVENT_TYPES } from "@/lib/db/schema";
import { parseWarsawInput } from "@/lib/format/date";
import { idSchema } from "./common";

export const VIDEO_SECONDS = { min: 5, max: 600 } as const;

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

const videoRange = `Podaj liczbę od ${VIDEO_SECONDS.min} do ${VIDEO_SECONDS.max} sekund.`;

export const eventSettingsSchema = z.object({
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
  maxVideoSeconds: z.coerce
    .number(videoRange)
    .int(videoRange)
    .min(VIDEO_SECONDS.min, videoRange)
    .max(VIDEO_SECONDS.max, videoRange),
});

export type EventSettings = z.infer<typeof eventSettingsSchema>;
