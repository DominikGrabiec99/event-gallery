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
  /** Wszystkie poprawne rekordy; uszkodzone i pliki bez rekordu są usuwane. */
  list(): Promise<UploadRecord[]>;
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

export function splitRecords(entries: [key: string, value: unknown][]): {
  records: UploadRecord[];
  broken: string[];
} {
  const records: UploadRecord[] = [];
  const broken: string[] = [];
  for (const [key, value] of entries) {
    const parsed = uploadRecordSchema.safeParse(value);
    if (parsed.success) records.push(parsed.data);
    else broken.push(key);
  }
  return { records, broken };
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
      transaction([UPLOADS, FILES], "readwrite", (tx) => {
        const uploads = tx.objectStore(UPLOADS);
        const files = tx.objectStore(FILES);
        const keys = uploads.getAllKeys();
        const values = uploads.getAll();
        const fileKeys = files.getAllKeys();
        let records: UploadRecord[] = [];
        fileKeys.onsuccess = () => {
          const split = splitRecords(
            keys.result.map((key, index) => [
              String(key),
              values.result[index],
            ]),
          );
          records = split.records;
          for (const id of split.broken) uploads.delete(id);
          const known = new Set(records.map((record) => record.id));
          for (const key of fileKeys.result) {
            if (!known.has(String(key))) files.delete(key);
          }
        };
        return () => records;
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
          if (next) uploads.put(next);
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
