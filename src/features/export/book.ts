/** Dane księgi gości do druku. */
import { toGalleryItem } from "@/features/gallery/server";
import type { Db } from "@/lib/db/client";
import type { EventRecord } from "@/lib/db/schema";
import type { StorageAdapter } from "@/lib/storage/types";
import { sha256Hex } from "@/lib/utils/hex";
import type { GalleryItem } from "@/lib/validation/gallery";
import { readGuestbook } from "./server";

type BookEntry = {
  id: string;
  /** Podpis zawsze, także gdy goście nie widzą autorów plików. */
  guestName: string;
  body: string;
  writtenAt: number;
  attachment: GalleryItem | null;
};

/** Zmienia się, gdy zmienia się to, co trafiłoby do druku. */
function bookStamp(entries: readonly BookEntry[]): Promise<string> {
  return sha256Hex(
    JSON.stringify(
      entries.map(({ id, guestName, body, attachment }) => [
        id,
        guestName,
        body,
        attachment?.id ?? null,
      ]),
    ),
  );
}

/** Widoczne wpisy od najstarszego (kolejność pisania, nie akceptacji). */
export async function readPrintBook(
  db: Db,
  storage: StorageAdapter,
  event: EventRecord,
  now = Date.now(),
) {
  const { records, attachments } = await readGuestbook(db, event);
  const entries: BookEntry[] = await Promise.all(
    records
      .filter((wish) => wish.status === "visible")
      .map(async (wish) => {
        const file = attachments.get(wish.id);
        return {
          id: wish.id,
          guestName: wish.guestName,
          body: wish.body,
          writtenAt: wish.createdAt,
          attachment:
            file && file.status !== "hidden"
              ? await toGalleryItem(file, event, storage, undefined)
              : null,
        };
      }),
  );
  return {
    entries,
    stamp: await bookStamp(entries),
    /** Oczekujące na akceptację: nie ma ich w książce. */
    pending: records.filter((wish) => wish.status === "pending").length,
    readAt: now,
  };
}
