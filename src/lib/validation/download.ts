import { z } from "zod";
import { idListSchema } from "./common";
import type { DownloadLimits } from "./limits";

export const downloadRequestSchema = z.object({ mediaIds: idListSchema });

export type DownloadFile = {
  id: string;
  filename: string;
  /** Link z `Content-Disposition: attachment`. */
  url: string;
  mime: string;
  sizeBytes: number;
  /** Kiedy plik dodano (nazwa i data pliku). */
  addedAt: number;
};

export type DownloadResponse = {
  files: DownloadFile[];
  /** Pliki usunięte albo niewidoczne dla gościa. */
  missingIds: string[];
  /** Aktualne limity paczek, żeby otwarta karta nie trzymała starych. */
  limits: DownloadLimits;
};
