import type { MediaRecord } from "@/lib/db/schema";
import { thumbKey } from "@/lib/storage/keys";
import type { StorageAdapter } from "@/lib/storage/types";

/**
 * Czy oryginał dotarł w całości, a jeśli tak, to pod jakim kluczem leży
 * miniatura (null = nie ma). null = pliku nie ma albo jest ucięty.
 */
export async function findArrivedUpload(
  storage: StorageAdapter,
  record: MediaRecord,
): Promise<{ thumbKey: string | null } | null> {
  const stored = await storage.head(record.originalKey);
  if (!stored || stored.sizeBytes !== record.sizeBytes) return null;
  const thumb = thumbKey(record.eventId, record.id);
  const hasThumb = (await storage.head(thumb)) !== null;
  return { thumbKey: hasThumb ? thumb : null };
}
