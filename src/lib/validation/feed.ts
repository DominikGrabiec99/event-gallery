import { z } from "zod";
import { idSchema } from "./common";

/**
 * Wspólne dla list „od najnowszych” (galeria, księga gości): kursor
 * `<publishedAt>_<id>` najstarszego elementu poprzedniej strony i `since`
 * dla odświeżania w tle.
 */
export const FEED_PAGE_SIZE = 60;

export const cursorSchema = z
  .string()
  .regex(/^\d+_[^_]+$/)
  .transform((value) => {
    const [publishedAt, id] = value.split("_");
    return { publishedAt: Number(publishedAt), id };
  })
  .refine((cursor) => idSchema.safeParse(cursor.id).success);

export const feedQueryShape = {
  guestId: idSchema.optional(),
  cursor: cursorSchema.optional(),
  /** Tylko elementy opublikowane od podanego znacznika czasu (odświeżanie co 15 s). */
  since: z.coerce.number().int().nonnegative().optional(),
};

export type FeedCursor = z.infer<typeof cursorSchema>;

export type FeedItemBase = { id: string; publishedAt: number };

export type FeedPage<T extends FeedItemBase> = {
  items: T[];
  nextCursor: string | null;
  /** `events.content_revision` z chwili odczytu. */
  revision: number;
  /** Kiedy (zegar serwera) wydano linki do plików tej strony. */
  issuedAt: number;
};

export function encodeCursor(item: FeedItemBase): string {
  return `${item.publishedAt}_${item.id}`;
}
