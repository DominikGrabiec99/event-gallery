import { and, inArray } from "drizzle-orm";
import { chunk } from "@/lib/async/collections";
import type { Db } from "@/lib/db/client";
import { media, type EventRecord, type MediaRecord } from "@/lib/db/schema";
import type { StorageAdapter } from "@/lib/storage/types";
import type { DownloadResponse } from "@/lib/validation/download";
import { galleryConditions, visibleToGuest } from "@/features/gallery/server";
import { downloadFilename } from "./filename";

/** D1 przyjmuje maks. 100 parametrów w zapytaniu (poza id są jeszcze warunki). */
const IDS_PER_QUERY = 80;

/** Linki do pobrania dla plików, które gość może zobaczyć; kolejność jak w żądaniu. */
export async function listDownloadFiles(
  db: Db,
  storage: StorageAdapter,
  event: EventRecord,
  { mediaIds, guestId }: { mediaIds: string[]; guestId: string | undefined },
): Promise<DownloadResponse> {
  const requested = [...new Set(mediaIds)];
  const found = new Map<string, MediaRecord>();
  for (const ids of chunk(requested, IDS_PER_QUERY)) {
    const records = await db
      .select()
      .from(media)
      .where(
        and(
          ...galleryConditions(event),
          visibleToGuest(guestId),
          inArray(media.id, ids),
        ),
      );
    for (const record of records) found.set(record.id, record);
  }

  const files = await Promise.all(
    requested
      .flatMap((id) => found.get(id) ?? [])
      .map(async (record) => {
        const publishedAt = record.publishedAt ?? record.createdAt;
        const filename = downloadFilename({
          id: record.id,
          publishedAt,
          authorName: event.showAuthor ? record.guestName : null,
          extension: record.originalKey.split(".").pop()!,
        });
        return {
          id: record.id,
          filename,
          url: await storage.createDownloadUrl(record.originalKey, {
            filename,
          }),
          mime: record.mime,
          sizeBytes: record.sizeBytes,
          publishedAt,
        };
      }),
  );
  return { files, missingIds: requested.filter((id) => !found.has(id)) };
}
