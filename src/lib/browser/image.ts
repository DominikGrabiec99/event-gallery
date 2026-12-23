/** Wczytywanie i pomniejszanie obrazów w przeglądarce (canvas). */

const LOAD_TIMEOUT_MS = 10_000;

/** `fallback`, gdy przeglądarka nie odpowie w rozsądnym czasie. */
export function withLoadTimeout<T>(
  promise: Promise<T>,
  fallback: T,
): Promise<T> {
  return Promise.race([
    promise,
    new Promise<T>((resolve) =>
      setTimeout(() => resolve(fallback), LOAD_TIMEOUT_MS),
    ),
  ]);
}

/** null, gdy przeglądarka nie umie zdekodować formatu (np. HEIC w Chrome). */
export async function loadImage(url: string): Promise<HTMLImageElement | null> {
  const image = new Image();
  image.decoding = "async";
  const loaded = await withLoadTimeout(
    new Promise<boolean>((resolve) => {
      image.onload = () => resolve(true);
      image.onerror = () => resolve(false);
      image.src = url;
    }),
    false,
  );
  return loaded ? image : null;
}

/**
 * Rysuje źródło pomniejszone tak, żeby zmieściło się w ramce `maxWidth` ×
 * `maxHeight` (bez powiększania), i koduje je. Orientacja z EXIF jest już
 * uwzględniona przez element źródłowy.
 */
export async function drawScaled(
  source: CanvasImageSource,
  width: number,
  height: number,
  {
    maxWidth,
    maxHeight,
    mime,
    quality,
    background,
  }: {
    maxWidth: number;
    maxHeight: number;
    mime: string;
    quality: number;
    /** Kolor pod przezroczystością (JPEG zrobiłby z niej czerń). */
    background?: string;
  },
): Promise<Blob | null> {
  if (!width || !height) return null;
  const scale = Math.min(1, maxWidth / width, maxHeight / height);
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  const context = canvas.getContext("2d");
  if (!context) return null;
  if (background) {
    context.fillStyle = background;
    context.fillRect(0, 0, canvas.width, canvas.height);
  }
  context.drawImage(source, 0, 0, canvas.width, canvas.height);
  return new Promise((resolve) => canvas.toBlob(resolve, mime, quality));
}
