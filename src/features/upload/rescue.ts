/** Porzucone wysyłki: wspólne dla sprzątania w panelu i crona. */
import { and, eq } from "drizzle-orm";
import type { Db } from "@/lib/db/client";
import { media, wishes, type MediaRecord } from "@/lib/db/schema";
import type { StorageAdapter } from "@/lib/storage/types";
import { findArrivedUpload } from "./arrived";

/** Dłużej niż 30 dni, przez które telefon gościa może jeszcze dosłać plik. */
export const STALE_UPLOAD_MS = 45 * 24 * 60 * 60 * 1000;

/**
 * Plik, który dotarł w całości bez potwierdzenia, to może jedyna kopia na
 * serwerze: trafia do akceptacji. false = nie dotarł.
 */
export async function rescueUpload(
  db: Db,
  storage: StorageAdapter,
  record: MediaRecord,
): Promise<boolean> {
  // `failed` to załącznik zastąpiony przez gościa innym.
  if (record.status !== "uploading") return false;
  const arrived = await findArrivedUpload(storage, record);
  if (!arrived) return false;
  const [wish] = record.wishId
    ? await db
        .select({ status: wishes.status })
        .from(wishes)
        .where(eq(wishes.id, record.wishId))
    : [];
  await db
    .update(media)
    .set({
      // Przy widocznym wpisie „oczekujący” załącznik widzieliby goście.
      status: wish?.status === "visible" ? "hidden" : "pending",
      thumbKey: arrived.thumbKey,
      publishedAt: record.createdAt,
    })
    .where(and(eq(media.id, record.id), eq(media.status, "uploading")));
  return true;
}
