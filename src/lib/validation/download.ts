import { z } from "zod";
import { idSchema } from "./common";

/** Maksymalna liczba plików w jednym żądaniu linków do pobrania. */
export const DOWNLOAD_MAX_IDS = 100;

export const downloadRequestSchema = z.object({
  mediaIds: z.array(idSchema).min(1).max(DOWNLOAD_MAX_IDS),
});

export type DownloadFile = {
  id: string;
  filename: string;
  /** Link z `Content-Disposition: attachment`. */
  url: string;
  mime: string;
  sizeBytes: number;
  publishedAt: number;
};

export type DownloadResponse = {
  files: DownloadFile[];
  /** Pliki usunięte albo niewidoczne dla gościa. */
  missingIds: string[];
};
