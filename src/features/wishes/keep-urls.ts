import { keepMediaUrls } from "@/lib/hooks/feed-state";
import type { WishItem } from "@/lib/validation/wishes";

/** Nowsza wersja wpisu z dotychczasowymi linkami tego samego załącznika. */
export function keepWishUrls(previous: WishItem, next: WishItem): WishItem {
  const { attachment } = next;
  return attachment && previous.attachment?.id === attachment.id
    ? { ...next, attachment: keepMediaUrls(previous.attachment, attachment) }
    : next;
}
