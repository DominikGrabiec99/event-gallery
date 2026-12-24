/** Po tym czasie przeglądarka na pewno przejęła pobieranie z ramki. */
const FRAME_REMOVE_DELAY_MS = 60_000;

/**
 * Pobiera plik przez tymczasowy link `<a download>`. Dla obcej domeny atrybut
 * `download` nie działa (link otworzyłby plik zamiast aplikacji), więc używamy
 * ukrytej ramki; o pobraniu i nazwie decyduje `Content-Disposition` serwera.
 */
export function triggerDownload(url: string, filename: string): void {
  if (new URL(url, location.href).origin !== location.origin) {
    const frame = document.createElement("iframe");
    frame.hidden = true;
    frame.src = url;
    document.body.appendChild(frame);
    setTimeout(() => frame.remove(), FRAME_REMOVE_DELAY_MS);
    return;
  }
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
