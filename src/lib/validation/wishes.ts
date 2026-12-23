import { z } from "zod";
import type { WishRecord } from "@/lib/db/schema";
import { GUEST_NAME_MAX_LENGTH } from "@/lib/guest/identity";
import { idSchema } from "./common";
import { feedQueryShape, type FeedPage } from "./feed";
import type { GalleryItem } from "./gallery";
import { LIMITS } from "./limits";

/** Autor może poprawić albo usunąć wpis przez 15 minut od dodania. */
export const WISH_EDIT_WINDOW_MS = 15 * 60 * 1000;

function tooLongMessage(maxChars: number): string {
  return `Wpis może mieć maksymalnie ${maxChars} znaków`;
}

/** Twarda granica; limit wydarzenia sprawdza `checkWishBody`. */
const bodySchema = z
  .string()
  .trim()
  .min(1, "Napisz kilka słów życzeń.")
  .max(LIMITS.wishMaxChars.max, `${tooLongMessage(LIMITS.wishMaxChars.max)}.`);

/** Długość treści (bez spacji na brzegach) względem limitu wydarzenia. */
export function checkWishBody(body: string, maxChars: number): string | null {
  const { length } = body.trim();
  return length > maxChars
    ? `${tooLongMessage(maxChars)} (teraz: ${length}).`
    : null;
}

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
  /** Nadany przez przeglądarkę: ponowione wysłanie nie tworzy drugiego wpisu. */
  wishId: idSchema.optional(),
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
