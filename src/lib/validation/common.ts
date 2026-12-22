import { z } from "zod";

/** Identyfikator rekordu (UUID): wydarzenia, pliku, gościa. */
export const idSchema = z.uuid();

/** Akcja gościa na własnym zasobie (usuwanie, potwierdzenie) — guestId z jego przeglądarki. */
export const guestActionSchema = z.object({ guestId: idSchema });
