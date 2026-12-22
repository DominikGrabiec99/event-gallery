import { z } from "zod";
import type { MediaRecord } from "@/lib/db/schema";
import { idSchema } from "./common";

export const GALLERY_PAGE_SIZE = 60;

export const GALLERY_FILTERS = ["all", "video", "mine"] as const;
export type GalleryFilter = (typeof GALLERY_FILTERS)[number];

/** Kursor stronicowania: `<publishedAt>_<id>` najstarszego elementu poprzedniej strony. */
const cursorSchema = z
  .string()
  .regex(/^\d+_[^_]+$/)
  .transform((value) => {
    const [publishedAt, id] = value.split("_");
    return { publishedAt: Number(publishedAt), id };
  })
  .refine((cursor) => idSchema.safeParse(cursor.id).success);

export const galleryQuerySchema = z
  .object({
    filter: z.enum(GALLERY_FILTERS).default("all"),
    guestId: idSchema.optional(),
    cursor: cursorSchema.optional(),
    /** Tylko elementy opublikowane od podanego znacznika czasu (odświeżanie co 15 s). */
    since: z.coerce.number().int().nonnegative().optional(),
  })
  .refine((query) => query.filter !== "mine" || query.guestId, {
    message: "Filtr „moje” wymaga identyfikatora gościa.",
    path: ["guestId"],
  });

export type GalleryQuery = z.infer<typeof galleryQuerySchema>;

export const deleteMediaSchema = z.object({ guestId: idSchema });

export type GalleryItem = {
  id: string;
  kind: MediaRecord["kind"];
  status: MediaRecord["status"];
  thumbUrl: string | null;
  url: string;
  width: number | null;
  height: number | null;
  durationS: number | null;
  /** null, gdy organizator wyłączył pokazywanie autorów albo gość nie podał imienia. */
  authorName: string | null;
  /** Kiedy plik trafił do galerii (sortowanie i odświeżanie). */
  publishedAt: number;
  /** Plik dodany przez bieżącego gościa (może go usunąć). */
  mine: boolean;
};

export type GalleryPage = {
  items: GalleryItem[];
  nextCursor: string | null;
};

export function encodeCursor(
  item: Pick<GalleryItem, "publishedAt" | "id">,
): string {
  return `${item.publishedAt}_${item.id}`;
}
