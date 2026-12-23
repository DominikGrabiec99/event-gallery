import type { MediaRecord } from "@/lib/db/schema";
import { drawScaled, loadImage, withLoadTimeout } from "@/lib/browser/image";

import { THUMB_MIME } from "@/lib/storage/keys";

const THUMB = {
  maxWidth: 480,
  maxHeight: 480,
  mime: THUMB_MIME,
  quality: 0.8,
};

export type MediaInfo = {
  width?: number;
  height?: number;
  durationS?: number;
  thumb: Blob | null;
};

async function inspectPhoto(url: string): Promise<MediaInfo> {
  const image = await loadImage(url);
  // Przeglądarka nie umie zdekodować formatu (np. HEIC na Androidzie):
  // plik i tak wysyłamy, tylko bez miniatury.
  if (!image) return { thumb: null };
  const { naturalWidth: width, naturalHeight: height } = image;
  return {
    width,
    height,
    thumb: await drawScaled(image, width, height, THUMB),
  };
}

async function inspectVideo(url: string): Promise<MediaInfo> {
  const video = document.createElement("video");
  video.muted = true;
  video.playsInline = true;
  video.preload = "metadata";

  const metadata = await withLoadTimeout(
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
  const seeked = await withLoadTimeout(
    new Promise<boolean>((resolve) => {
      video.onseeked = () => resolve(true);
      video.currentTime = Math.min(0.5, (durationS ?? 1) / 2);
    }),
    false,
  );
  const thumb = seeked ? await drawScaled(video, width, height, THUMB) : null;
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
