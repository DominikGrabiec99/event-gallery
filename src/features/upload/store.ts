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
  list(): Promise<StoredUploads>;
  /** Usuwa rekordy starsze niż `cutoff` i pliki bez żywego rekordu. */
  sweep(cutoff: number): Promise<void>;
  put(records: UploadRecord[]): Promise<void>;
  /**
   * Atomowy odczyt i zapis. `change` zwraca nową wersję albo null (bez zmian).
   * Zwraca rekord sprzed zmiany (`removed` = usunięty); brakującego ani
   * usuniętego nie tworzy.
   */
  update(
    id: string,
    change: (record: UploadRecord) => UploadRecord | null,
  ): Promise<UploadRecord | "removed" | null>;
  putFile(id: string, file: File): Promise<void>;
  getFile(id: string): Promise<File | null>;
  removeFile(id: string): Promise<void>;
  /** Usuwa pliki, a w miejsce rekordów zostawia ślad, w jednej transakcji. */
  remove(ids: string[]): Promise<void>;
};

/**
 * Ślad po usuniętym pliku: inna karta, która go jeszcze pamięta, nie wyśle go
 * ponownie. Sam brak rekordu (np. wyczyszczony magazyn) nic nie znaczy.
 */
export function tombstone(id: string) {
  return { id, removed: true, createdAt: Date.now() };
}

export function isRemoved(value: unknown): boolean {
  return (value as { removed?: unknown } | null)?.removed === true;
}

export type StoredUploads = {
  records: UploadRecord[];
  /** Identyfikatory usuniętych plików. */
  removed: ReadonlySet<string>;
};

/**
 * Nieczytelnych (np. z nowszej wersji aplikacji) nie ruszamy: ich pliki to
 * nadal zdjęcia gościa.
 */
export function readUploads(values: unknown[]): StoredUploads {
  const records: UploadRecord[] = [];
  const removed = new Set<string>();
  for (const value of values) {
    const parsed = uploadRecordSchema.safeParse(value);
    if (isRemoved(value)) removed.add((value as { id: string }).id);
    else if (parsed.success) records.push(parsed.data);
  }
  return { records, removed };
}

/**
 * Rekord po sprzątaniu; null = usunąć. Wiek liczymy z `createdAt` (żadna
 * wersja go nie zmienia), a rekordowi bez daty nadajemy ją teraz.
 */
export function swept(value: unknown, cutoff: number): object | null {
  const record = value as { createdAt?: unknown };
  if (typeof record.createdAt !== "number") {
    return { ...record, createdAt: Date.now() };
  }
  return record.createdAt < cutoff ? null : record;
}

const UPLOADS = "uploads";
const FILES = "files";

export function createIdbUploadStore(): UploadStore {
  const transaction = createDatabase("event-gallery", 1, (db) => {
    db.createObjectStore(UPLOADS, { keyPath: "id" });
    db.createObjectStore(FILES, { keyPath: "id" });
  });
  return {
    list: () =>
      transaction([UPLOADS], "readonly", (tx) => {
        const request = tx.objectStore(UPLOADS).getAll();
        return () => readUploads(request.result);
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
            const value: unknown = values.result[index];
            const next = swept(value, cutoff);
            if (!next) uploads.delete(key);
            else {
              if (next !== value) uploads.put(next);
              if (!isRemoved(next)) known.add(key);
            }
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
        let found: UploadRecord | "removed" | null = null;
        request.onsuccess = () => {
          if (isRemoved(request.result)) {
            found = "removed";
            return;
          }
          const record =
            uploadRecordSchema.safeParse(request.result).data ?? null;
          found = record;
          const next = record && change(record);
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
    removeFile: (id) =>
      transaction([FILES], "readwrite", (tx) => {
        tx.objectStore(FILES).delete(id);
        return () => {};
      }),
    remove: (ids) =>
      transaction([UPLOADS, FILES], "readwrite", (tx) => {
        for (const id of ids) {
          tx.objectStore(UPLOADS).put(tombstone(id));
          tx.objectStore(FILES).delete(id);
        }
        return () => {};
      }),
  };
}
