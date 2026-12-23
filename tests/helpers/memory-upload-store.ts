import {
  isExpired,
  validRecords,
  type UploadStore,
} from "@/features/upload/store";
import type { UploadRecord } from "@/lib/validation/upload-record";

/**
 * Magazyn w pamięci o zachowaniu jak IndexedDB (idb.ts sprawdzają e2e):
 * operacje w kolejności zlecenia, kopie rekordów, to samo sprzątanie.
 * `fail` / `hang` udają brak miejsca i zawieszoną bazę.
 */
export function createMemoryUploadStore() {
  const records = new Map<string, unknown>();
  const files = new Map<string, File>();
  const log: string[] = [];
  const faults = {
    fail: new Set<keyof UploadStore>(),
    hang: new Set<keyof UploadStore>(),
  };

  function operation<T>(name: keyof UploadStore, run: () => T): Promise<T> {
    if (faults.hang.has(name)) return new Promise<T>(() => {});
    if (faults.fail.has(name)) {
      return Promise.reject(new Error(`magazyn: ${name}`));
    }
    return Promise.resolve(run());
  }

  const find = (id: string) => validRecords([records.get(id)])[0] ?? null;
  const drop = (id: string) => {
    records.delete(id);
    files.delete(id);
  };

  const store: UploadStore = {
    list: () =>
      operation("list", () =>
        structuredClone(validRecords([...records.values()])),
      ),
    sweep: (cutoff) =>
      operation("sweep", () => {
        for (const [id, value] of records) {
          if (isExpired(value, cutoff)) records.delete(id);
        }
        for (const id of files.keys()) {
          if (!records.has(id)) files.delete(id);
        }
      }),
    put: (next) =>
      operation("put", () => {
        for (const record of next) {
          records.set(record.id, structuredClone(record));
        }
      }),
    update: (id, change) =>
      operation("update", () => {
        const found = find(id);
        const next = found && change(structuredClone(found));
        if (next) {
          records.set(id, { ...(records.get(id) as object), ...next });
        }
        return found;
      }),
    putFile: (id, file) =>
      operation("putFile", () => {
        log.push(file.name);
        files.set(id, file);
      }),
    getFile: (id) => operation("getFile", () => files.get(id) ?? null),
    removeFile: (id) => operation("removeFile", () => void files.delete(id)),
    remove: (ids) => operation("remove", () => ids.forEach(drop)),
  };

  return {
    store,
    faults,
    /** Nazwy plików w kolejności zapisu zawartości. */
    log,
    records,
    files,
    get: (id: string) => find(id) as UploadRecord | null,
  };
}
