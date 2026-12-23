import { z } from "zod";

/** Identyfikator rekordu (UUID): wydarzenia, pliku, gościa. */
export const idSchema = z.uuid();

/** Maksymalna liczba rekordów w jednym żądaniu (pobieranie, moderacja). */
export const ID_LIST_MAX = 100;

export const idListSchema = z.array(idSchema).min(1).max(ID_LIST_MAX);

/** Akcja gościa na własnym zasobie (usuwanie, potwierdzenie) — guestId z jego przeglądarki. */
export const guestActionSchema = z.object({ guestId: idSchema });
