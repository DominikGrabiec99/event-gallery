import { sleep } from "@/lib/async/retry";
import { triggerDownload } from "@/lib/browser/trigger-download";
import type { DownloadFile } from "@/lib/validation/download";

/** Odstęp między plikami — bez niego przeglądarki gubią część pobrań. */
const DELAY_MS = 800;

export async function downloadSequentially(
  files: readonly DownloadFile[],
  options: {
    signal: AbortSignal;
    onSaved(id: string): void;
    /** Aktualny link pliku; null = pliku już nie ma. */
    resolveUrl?(file: DownloadFile): Promise<string | null>;
    trigger?: typeof triggerDownload;
    wait?: typeof sleep;
  },
): Promise<void> {
  const { signal, onSaved, trigger = triggerDownload, wait = sleep } = options;
  const { resolveUrl = async (file: DownloadFile) => file.url } = options;
  for (const [index, file] of files.entries()) {
    if (index > 0) await wait(DELAY_MS, signal);
    const url = await resolveUrl(file);
    signal.throwIfAborted();
    if (!url) continue;
    trigger(url, file.filename);
    onSaved(file.id);
  }
}
