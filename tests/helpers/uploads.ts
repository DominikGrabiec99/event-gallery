/** Rekordy i pliki do testów trwałej kolejki. */
import type { NewUpload } from "@/features/upload/vault";

export function newUpload(
  overrides: Partial<NewUpload["record"]> & { bytes?: string } = {},
): NewUpload {
  const { bytes = "zdjecie", ...fields } = overrides;
  const name = fields.name ?? "IMG_1.jpg";
  const file = new File([bytes], name, { type: "image/jpeg" });
  return {
    file,
    record: {
      id: crypto.randomUUID(),
      eventId: "event",
      token: "token00000",
      owner: "tab",
      guestId: crypto.randomUUID(),
      guestName: "Ania",
      name,
      mime: "image/jpeg",
      sizeBytes: file.size,
      lastModified: 0,
      createdAt: Date.now(),
      state: "waiting",
      ...fields,
    },
  };
}

/** Czeka, aż zlecone zapisy się wykonają (magazyn w pamięci). */
export const settle = () => new Promise((resolve) => setTimeout(resolve, 5));
