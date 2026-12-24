/** Eksport całego wydarzenia: zapytania API i stan paczek w przeglądarce. */
import { z } from "zod";
import { idListSchema } from "./common";
import type { DownloadFile } from "./download";
import { cursorSchema } from "./feed";

export const EXPORT_PAGE_SIZE = 500;

/** `?unpublished=1` = także ukryte i oczekujące. */
export const exportWishesQuerySchema = z.object({
  unpublished: z.literal("1").optional(),
});

export const exportFilesQuerySchema = exportWishesQuerySchema.extend({
  /** `<createdAt>_<id>` ostatniego pliku poprzedniej strony. */
  cursor: cursorSchema.optional(),
});

export const exportLinksSchema = z.object({
  mediaIds: idListSchema,
  includeUnpublished: z.boolean(),
});

export type ExportFile = { id: string; sizeBytes: number };

export type ExportFilesPage = {
  items: ExportFile[];
  nextCursor: string | null;
  /** Skrót spisu wpisów w wybranym zakresie (tylko na pierwszej stronie). */
  wishesStamp?: string;
  /** Ile wpisów ma ten spis (tylko na pierwszej stronie). */
  wishesCount?: number;
  /** Czego nie ma w żadnym eksporcie (tylko na pierwszej stronie). */
  outside?: OutsideExport;
};

/** Niedokończone wysyłki i wpisy-szkice (z ich załącznikami). */
export type OutsideExport = { files: number; drafts: number };

/** Nagłówek `wpisy.txt`: skróty spisów, które ten plik w sobie zawiera. */
export const WISHES_STAMPS_HEADER = "x-wishes-stamps";

export const wishesStampsSchema = z.array(z.string());

export type ExportDownloadFile = DownloadFile & { author: string | null };

export type ExportLinksResponse = {
  /** `filename` zawiera folder w archiwum. */
  files: ExportDownloadFile[];
  missingIds: string[];
};

/** Plik, którego nie da się pobrać — do odszukania w moderacji. */
const lostFileSchema = z.object({
  id: z.string(),
  name: z.string(),
  author: z.string().nullable(),
});

export type LostFile = z.infer<typeof lostFileSchema>;

const savedPackSchema = z.object({
  number: z.int().positive(),
  /** Pliki, które trafiły do archiwum. */
  ids: z.array(z.string()),
  /** Pliki tej paczki, których nie udało się dodać. */
  failedIds: z.array(z.string()),
  /** Nieudane ponownie jako brakujące: nie wracają same do żadnej paczki. */
  lost: z.array(lostFileSchema),
  bytes: z.number().nonnegative(),
  savedAt: z.number(),
  unpublished: z.boolean(),
  /** false = bez okna zapisu, przeglądarka nie potwierdza zapisania. */
  confirmed: z.boolean(),
  wishesFailed: z.boolean(),
});

export const savedPacksSchema = z.array(savedPackSchema);

export type SavedPack = z.infer<typeof savedPackSchema>;
