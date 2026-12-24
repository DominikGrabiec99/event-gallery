/**
 * To, co przeglądarka trzyma o niewysłanych plikach i wpisie (IndexedDB,
 * localStorage). Sprawdzane przy odczycie: starsza albo uszkodzona zawartość
 * nie może wywrócić strony.
 *
 * ZGODNOŚĆ WSTECZ: w telefonach czekają zdjęcia zapisane przez starsze wersje
 * (i karty ze starszym kodem czytają zapisy nowszych). Nowe pole musi być
 * `optional()`, istniejącego nie wolno usunąć, zmienić mu nazwy ani typu, a do
 * `enum` nie dodajemy wartości bez obsługi w starym kodzie. `createdAt`
 * (liczba) zostaje zawsze: po nim sprzątamy to, czego nie umiemy odczytać.
 * Obok rekordów leżą ślady po usuniętych plikach (`removed: true`), więc pole
 * `removed` jest zajęte; ślad może mieć `deletion` (usunięcie do wykonania
 * na serwerze).
 */
import { z } from "zod";
import { idSchema } from "./common";
import { MEDIA_MIMES } from "./media";

export const uploadRecordSchema = z.object({
  /** Równe `clientUploadId` w API. */
  id: idSchema,
  eventId: z.string(),
  token: z.string(),
  /** Karta, która wysyła plik. */
  owner: z.string(),
  guestId: z.string(),
  guestName: z.string(),
  name: z.string(),
  mime: z.enum(MEDIA_MIMES),
  sizeBytes: z.int().nonnegative(),
  lastModified: z.number(),
  createdAt: z.number(),
  /** Czy zawartość pliku jest już zapisana (`none` = nie będzie potrzebna). */
  file: z.enum(["pending", "stored", "none"]),
  /** `form` = załącznik niewysłanego jeszcze wpisu. */
  state: z.enum(["form", "waiting", "manual", "rejected"]),
  message: z.string().optional(),
  /** Odrzucony przez limit wydarzenia: zostaje do ponowienia po jego zmianie. */
  limit: z.object({ durationS: z.number().optional() }).optional(),
  mediaId: z.string().optional(),
  /** Oryginał dotarł do storage. */
  sent: z.boolean().optional(),
  /** Próby przerwane z rzędu (np. karta ubita w trakcie). */
  interruptions: z.int().nonnegative(),
  /** Nieudane odczyty zawartości od ostatniego udanego. */
  readFailures: z.int().nonnegative().optional(),
  wish: z
    .object({ id: z.string(), guestName: z.string(), body: z.string() })
    .optional(),
});

export type UploadRecord = z.infer<typeof uploadRecordSchema>;

/** Plik porzucony przez gościa, którego serwer mógł już dostać. */
export const pendingDeletionSchema = z.object({
  eventId: z.string(),
  mediaId: z.string(),
  guestId: z.string(),
});

export type PendingDeletion = z.infer<typeof pendingDeletionSchema>;

export const wishDraftSchema = z.object({
  body: z.string(),
  wishId: idSchema.optional(),
  /** Czy pod `wishId` wysłano wpis z załącznikiem. */
  sentWithAttachment: z.boolean().optional(),
  attachment: z.object({ uploadId: idSchema, name: z.string() }).optional(),
});

export type WishDraft = z.infer<typeof wishDraftSchema>;
