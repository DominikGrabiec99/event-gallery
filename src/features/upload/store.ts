/**
 * Magazyn niewysłanych plików. Metadane zmieniają się często, więc zawartość
 * plików leży osobno i jest zapisywana raz.
 */
import { createDatabase } from "@/lib/browser/idb";
import {
  uploadRecordSchema,
  type UploadRecord,
} from "@/lib/validation/upload-record";

export type UploadStore = {
  /**
   * Rekordy, które umiemy odczytać. Tylko odczyt metadanych, więc trwający
   * zapis dużego filmu go nie wstrzymuje.
   */
  list(): Promise<UploadRecord[]>;
  /** Usuwa rekordy starsze niż `cutoff` i pliki bez rekordu. */
  sweep(cutoff: number): Promise<void>;
  put(records: UploadRecord[]): Promise<void>;
  /**
   * Atomowy odczyt i zapis. `change` zwraca nową wersję albo null (bez zmian).
   * Zwraca rekord sprzed zmiany; brakującego nie tworzy.
   */
  update(
    id: string,
    change: (record: UploadRecord) => UploadRecord | null,
  ): Promise<UploadRecord | null>;
  putFile(id: string, file: File): Promise<void>;
  getFile(id: string): Promise<File | null>;
  removeFile(id: string): Promise<void>;
  /** Usuwa rekordy razem z plikami. */
  remove(ids: string[]): Promise<void>;
};

/**
 * Nieczytelnych (np. z nowszej wersji aplikacji) nie ruszamy: ich pliki to
 * nadal zdjęcia gościa.
 */
export function validRecords(values: unknown[]): UploadRecord[] {
  return values.flatMap((value) => {
    const parsed = uploadRecordSchema.safeParse(value);
    return parsed.success ? [parsed.data] : [];
  });
}

/** Także dla nieczytelnych: wystarcza data, której żadna wersja nie zmienia. */
export function isExpired(value: unknown, cutoff: number): boolean {
  const createdAt = (value as { createdAt?: unknown } | null)?.createdAt;
  return typeof createdAt === "number" && createdAt < cutoff;
}

const UPLOADS = "uploads";
const FILES = "files";

export function createIdbUploadStore(): UploadStore {
  const transaction = createDatabase("event-gallery", 1, (db) => {
    db.createObjectStore(UPLOADS, { keyPath: "id" });
    db.createObjectStore(FILES, { keyPath: "id" });
  });
  const remove = (stores: string[], ids: string[]) =>
    transaction(stores, "readwrite", (tx) => {
      for (const store of stores) {
        for (const id of ids) tx.objectStore(store).delete(id);
      }
      return () => {};
    });

  return {
    list: () =>
      transaction([UPLOADS], "readonly", (tx) => {
        const request = tx.objectStore(UPLOADS).getAll();
        return () => validRecords(request.result);
      }),
    sweep: (cutoff) =>
      transaction([UPLOADS, FILES], "readwrite", (tx) => {
        const uploads = tx.objectStore(UPLOADS);
        const files = tx.objectStore(FILES);
        const keys = uploads.getAllKeys();
        const values = uploads.getAll();
        const fileKeys = files.getAllKeys();
        fileKeys.onsuccess = () => {
          const known = new Set<IDBValidKey>();
          keys.result.forEach((key, index) => {
            if (isExpired(values.result[index], cutoff)) uploads.delete(key);
            else known.add(key);
          });
          for (const key of fileKeys.result) {
            if (!known.has(key)) files.delete(key);
          }
        };
        return () => {};
      }),
    put: (records) =>
      transaction([UPLOADS], "readwrite", (tx) => {
        for (const record of records) tx.objectStore(UPLOADS).put(record);
        return () => {};
      }),
    update: (id, change) =>
      transaction([UPLOADS], "readwrite", (tx) => {
        const uploads = tx.objectStore(UPLOADS);
        const request = uploads.get(id);
        let found: UploadRecord | null = null;
        request.onsuccess = () => {
          found = uploadRecordSchema.safeParse(request.result).data ?? null;
          const next = found && change(found);
          // Pola dodane przez nowszą wersję zostają.
          if (next) uploads.put({ ...request.result, ...next });
        };
        return () => found;
      }),
    putFile: (id, file) =>
      transaction([FILES], "readwrite", (tx) => {
        tx.objectStore(FILES).put({ id, file });
        return () => {};
      }),
    getFile: (id) =>
      transaction([FILES], "readonly", (tx) => {
        const request = tx.objectStore(FILES).get(id);
        return () => {
          const file: unknown = request.result?.file;
          return file instanceof File ? file : null;
        };
      }),
    removeFile: (id) => remove([FILES], [id]),
    remove: (ids) => remove([UPLOADS, FILES], ids),
  };
}
