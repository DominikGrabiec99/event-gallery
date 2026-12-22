import { triggerDownload } from "@/lib/browser/trigger-download";
import type { DownloadFile } from "@/lib/validation/download";

/** Po tym czasie zwalniamy pamięć pobranego Bloba (przeglądarka zdążyła go zapisać). */
const REVOKE_DELAY_MS = 60_000;

/**
 * Strumień ZIP (bez kompresji). Plik, którego `open` nie otworzy (null), jest
 * pomijany; gdy nie uda się żaden, strumień kończy się błędem zamiast pustą paczką.
 */
export async function createZipStream(
  files: readonly DownloadFile[],
  open: (file: DownloadFile) => Promise<Response | null>,
): Promise<ReadableStream<Uint8Array>> {
  // Import dopiero przy pobieraniu: biblioteka nie trafia do paczki galerii ani do SSR.
  const { makeZip } = await import("client-zip");
  async function* entries() {
    let added = 0;
    for (const file of files) {
      const response = await open(file);
      if (!response?.body) continue;
      added++;
      yield {
        name: file.filename,
        lastModified: new Date(file.publishedAt),
        size: file.sizeBytes,
        input: response.body,
      };
    }
    if (added === 0) throw new Error("Brak plików do spakowania.");
  }
  return makeZip(entries());
}

/**
 * Okno „Zapisz jako”, gdy przeglądarka je ma — wywołać od razu po kliknięciu.
 * `null` = zapis przez Blob, `"cancelled"` = gość zamknął okno.
 */
export async function pickSaveTarget(
  filename: string,
): Promise<FileSystemFileHandle | null | "cancelled"> {
  if (!window.showSaveFilePicker) return null;
  try {
    return await window.showSaveFilePicker({
      suggestedName: filename,
      types: [
        {
          description: "Archiwum ZIP",
          accept: { "application/zip": [".zip"] },
        },
      ],
    });
  } catch (error) {
    return (error as Error).name === "AbortError" ? "cancelled" : null;
  }
}

export async function saveZip(
  stream: ReadableStream<Uint8Array>,
  filename: string,
  target: FileSystemFileHandle | null,
  signal: AbortSignal,
): Promise<void> {
  if (target) {
    await stream.pipeTo(await target.createWritable(), { signal });
    return;
  }
  const blob = await new Response(stream, {
    headers: { "content-type": "application/zip" },
  }).blob();
  signal.throwIfAborted();
  const url = URL.createObjectURL(blob);
  triggerDownload(url, filename);
  setTimeout(() => URL.revokeObjectURL(url), REVOKE_DELAY_MS);
}
