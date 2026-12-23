/** Pobiera plik przez tymczasowy link `<a download>`. */
export function triggerDownload(url: string, filename: string): void {
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
}

/** Po tym czasie zwalniamy pamięć pobranego Bloba (przeglądarka zdążyła go zapisać). */
const REVOKE_DELAY_MS = 60_000;

/** Przekazuje przeglądarce do zapisania dane zebrane w pamięci. */
export function saveBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  triggerDownload(url, filename);
  setTimeout(() => URL.revokeObjectURL(url), REVOKE_DELAY_MS);
}
