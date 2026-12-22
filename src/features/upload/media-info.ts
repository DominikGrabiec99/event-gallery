import type { MediaRecord } from "@/lib/db/schema";
import { THUMB_MIME } from "@/lib/storage/keys";

const THUMB_MAX_SIDE = 480;
const THUMB_QUALITY = 0.8;
const LOAD_TIMEOUT_MS = 10_000;

export type MediaInfo = {
  width?: number;
  height?: number;
  durationS?: number;
  thumb: Blob | null;
};

function withTimeout<T>(promise: Promise<T>, fallback: T): Promise<T> {
  return Promise.race([
    promise,
    new Promise<T>((resolve) =>
      setTimeout(() => resolve(fallback), LOAD_TIMEOUT_MS),
    ),
  ]);
}

/** Rysuje źródło w pomniejszeniu (dłuższy bok 480 px) i koduje do JPEG. */
async function drawThumb(
  source: CanvasImageSource,
  width: number,
  height: number,
): Promise<Blob | null> {
  if (!width || !height) return null;
  const scale = Math.min(1, THUMB_MAX_SIDE / Math.max(width, height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  const context = canvas.getContext("2d");
  if (!context) return null;
  context.drawImage(source, 0, 0, canvas.width, canvas.height);
  return new Promise((resolve) =>
    canvas.toBlob((blob) => resolve(blob), THUMB_MIME, THUMB_QUALITY),
  );
}

async function inspectPhoto(url: string): Promise<MediaInfo> {
  const image = new Image();
  image.decoding = "async";
  const loaded = await withTimeout(
    new Promise<boolean>((resolve) => {
      image.onload = () => resolve(true);
      image.onerror = () => resolve(false);
      image.src = url;
    }),
    false,
  );
  // Przeglądarka nie umie zdekodować formatu (np. HEIC na Androidzie):
  // plik i tak wysyłamy, tylko bez miniatury.
  if (!loaded) return { thumb: null };
  const { naturalWidth: width, naturalHeight: height } = image;
  return { width, height, thumb: await drawThumb(image, width, height) };
}

async function inspectVideo(url: string): Promise<MediaInfo> {
  const video = document.createElement("video");
  video.muted = true;
  video.playsInline = true;
  video.preload = "metadata";

  const metadata = await withTimeout(
    new Promise<boolean>((resolve) => {
      video.onloadedmetadata = () => resolve(true);
      video.onerror = () => resolve(false);
      video.src = url;
    }),
    false,
  );
  if (!metadata) return { thumb: null };

  const durationS = Number.isFinite(video.duration)
    ? video.duration
    : undefined;
  const { videoWidth: width, videoHeight: height } = video;
  const seeked = await withTimeout(
    new Promise<boolean>((resolve) => {
      video.onseeked = () => resolve(true);
      video.currentTime = Math.min(0.5, (durationS ?? 1) / 2);
    }),
    false,
  );
  const thumb = seeked ? await drawThumb(video, width, height) : null;
  return { width, height, durationS, thumb };
}

/** Wymiary, długość filmu i miniatura — liczone w przeglądarce, przed wysłaniem. */
export async function inspectMedia(
  file: File,
  kind: MediaRecord["kind"],
): Promise<MediaInfo> {
  const url = URL.createObjectURL(file);
  try {
    return kind === "photo" ? await inspectPhoto(url) : await inspectVideo(url);
  } catch {
    return { thumb: null };
  } finally {
    URL.revokeObjectURL(url);
  }
}
