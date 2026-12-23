import { z } from "zod";
import type { MediaRecord } from "@/lib/db/schema";
import { feedQueryShape, type FeedPage } from "./feed";

export const GALLERY_FILTERS = ["all", "video", "mine"] as const;
export type GalleryFilter = (typeof GALLERY_FILTERS)[number];

export const galleryQuerySchema = z
  .object({ filter: z.enum(GALLERY_FILTERS).default("all"), ...feedQueryShape })
  .refine((query) => query.filter !== "mine" || query.guestId, {
    message: "Filtr „moje” wymaga identyfikatora gościa.",
    path: ["guestId"],
  });

export type GalleryQuery = z.infer<typeof galleryQuerySchema>;

/** Plik do wyświetlenia (galeria i załączniki księgi gości). */
export type GalleryItem = {
  id: string;
  kind: MediaRecord["kind"];
  status: MediaRecord["status"];
  thumbUrl: string | null;
  url: string;
  width: number | null;
  height: number | null;
  durationS: number | null;
  sizeBytes: number;
  /** null, gdy organizator wyłączył pokazywanie autorów albo gość nie podał imienia. */
  authorName: string | null;
  /** Kiedy plik dodano (wyświetlana godzina). */
  addedAt: number;
  /** Kiedy plik trafił do galerii (tylko sortowanie i kursor). */
  publishedAt: number;
  /** Plik dodany przez bieżącego gościa (może go usunąć). */
  mine: boolean;
};

export type GalleryPage = FeedPage<GalleryItem>;
