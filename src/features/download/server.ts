import { and, inArray } from "drizzle-orm";
import type { Db } from "@/lib/db/client";
import { chunkIds } from "@/lib/db/queries/content";
import { media, type EventRecord, type MediaRecord } from "@/lib/db/schema";
import type { StorageAdapter } from "@/lib/storage/types";
import type { DownloadFile, DownloadResponse } from "@/lib/validation/download";
import { downloadLimits } from "@/lib/validation/limits";
import { galleryConditions, visibleToGuest } from "@/features/gallery/server";
import { downloadFilename } from "./filename";

/** Nazwa pobieranego pliku (bez folderu). */
export function recordFilename(
  record: MediaRecord,
  authorName: string | null,
): string {
  return downloadFilename({
    id: record.id,
    addedAt: record.createdAt,
    authorName,
    extension: record.originalKey.split(".").pop()!,
  });
}

/** Rekord pliku z linkiem do pobrania; `folder` (ze „/”) trafia tylko do ZIP. */
export async function toDownloadFile(
  storage: StorageAdapter,
  record: MediaRecord,
  { authorName, folder = "" }: { authorName: string | null; folder?: string },
): Promise<DownloadFile> {
  const filename = recordFilename(record, authorName);
  return {
    id: record.id,
    filename: `${folder}${filename}`,
    url: await storage.createDownloadUrl(record.originalKey, { filename }),
    mime: record.mime,
    sizeBytes: record.sizeBytes,
    addedAt: record.createdAt,
  };
}

/** Linki do pobrania dla plików, które gość może zobaczyć; kolejność jak w żądaniu. */
export async function listDownloadFiles(
  db: Db,
  storage: StorageAdapter,
  event: EventRecord,
  { mediaIds, guestId }: { mediaIds: string[]; guestId: string | undefined },
): Promise<DownloadResponse> {
  const requested = [...new Set(mediaIds)];
  const found = new Map<string, MediaRecord>();
  for (const ids of chunkIds(requested)) {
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
      .map((record) =>
        toDownloadFile(storage, record, {
          authorName: event.showAuthor ? record.guestName : null,
        }),
      ),
  );
  return {
    files,
    missingIds: requested.filter((id) => !found.has(id)),
    limits: downloadLimits(event),
  };
}
