import { z } from "zod";
import type { WishRecord } from "@/lib/db/schema";
import { GUEST_NAME_MAX_LENGTH } from "@/lib/guest/identity";
import { idSchema } from "./common";
import { feedQueryShape, type FeedPage } from "./feed";
import type { GalleryItem } from "./gallery";

export const WISH_BODY_MAX_LENGTH = 1000;
/** Autor może poprawić albo usunąć wpis przez 15 minut od dodania. */
export const WISH_EDIT_WINDOW_MS = 15 * 60 * 1000;

const bodySchema = z
  .string()
  .trim()
  .min(1, "Napisz kilka słów życzeń.")
  .max(
    WISH_BODY_MAX_LENGTH,
    `Wpis może mieć maksymalnie ${WISH_BODY_MAX_LENGTH} znaków.`,
  );

export const createWishSchema = z.object({
  guestId: idSchema,
  guestName: z
    .string()
    .trim()
    .min(1, "Podpisz się, żeby było wiadomo, od kogo są życzenia.")
    .max(GUEST_NAME_MAX_LENGTH),
  body: bodySchema,
  /** Wpis z załącznikiem czeka (draft), aż plik dotrze. */
  withAttachment: z.boolean(),
});

export type CreateWishInput = z.infer<typeof createWishSchema>;

export const updateWishSchema = z.object({
  guestId: idSchema,
  body: bodySchema,
});

export const wishesQuerySchema = z.object(feedQueryShape);
export type WishesQuery = z.infer<typeof wishesQuerySchema>;

export type WishItem = {
  id: string;
  guestName: string;
  body: string;
  status: WishRecord["status"];
  /** Kiedy wpis dodano (wyświetlana godzina). */
  addedAt: number;
  /** Kiedy wpis trafił do księgi (tylko sortowanie i kursor). */
  publishedAt: number;
  edited: boolean;
  mine: boolean;
  /** Do kiedy autor może edytować / usunąć wpis (null dla cudzych). */
  editableUntil: number | null;
  attachment: GalleryItem | null;
};

export type WishesPage = FeedPage<WishItem>;
