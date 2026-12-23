/**
 * To, co przeglądarka trzyma o niewysłanych plikach i wpisie (IndexedDB,
 * localStorage). Sprawdzane przy odczycie: starsza albo uszkodzona zawartość
 * nie może wywrócić strony.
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
  mediaId: z.string().optional(),
  /** Oryginał dotarł do storage. */
  sent: z.boolean().optional(),
  /** Próby przerwane z rzędu (np. karta ubita w trakcie). */
  interruptions: z.int().nonnegative(),
  wish: z
    .object({ id: z.string(), guestName: z.string(), body: z.string() })
    .optional(),
});

export type UploadRecord = z.infer<typeof uploadRecordSchema>;

export const wishDraftSchema = z.object({
  body: z.string(),
  wishId: idSchema.optional(),
  /** Czy pod `wishId` wysłano wpis z załącznikiem. */
  sentWithAttachment: z.boolean().optional(),
  attachment: z.object({ uploadId: idSchema, name: z.string() }).optional(),
});

export type WishDraft = z.infer<typeof wishDraftSchema>;
