import { z } from "zod";
import { EVENT_TYPES } from "@/lib/db/schema";

export const createEventSchema = z.object({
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
  /** Checkbox: przeglądarka wysyła „on” tylko gdy zaznaczony. */
  allowDownload: z
    .literal("on")
    .optional()
    .transform((value) => value === "on"),
  intent: z.enum(["draft", "active"]),
});

export type CreateEventInput = z.infer<typeof createEventSchema>;
