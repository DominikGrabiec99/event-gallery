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
  intent: z.enum(["draft", "active"]),
});

/** Identyfikator wydarzenia (UUID) z adresu albo formularza. */
export const eventIdSchema = z.uuid();

export type CreateEventInput = z.infer<typeof createEventSchema>;
