/**
 * Cienka warstwa nad IndexedDB: limit otwarcia (Safari potrafi nie
 * odpowiedzieć wcale) i ponowne otwarcie po zerwaniu połączenia.
 */
const OPEN_TIMEOUT_MS = 3_000;

export function createDatabase(
  name: string,
  version: number,
  upgrade: (db: IDBDatabase) => void,
) {
  let connection: Promise<IDBDatabase> | null = null;

  function open(): Promise<IDBDatabase> {
    if (connection) return connection;
    const opening = new Promise<IDBDatabase>((resolve, reject) => {
      let abandoned = false;
      const timer = setTimeout(() => {
        abandoned = true;
        reject(new Error("IndexedDB nie odpowiada"));
      }, OPEN_TIMEOUT_MS);
      const request = indexedDB.open(name, version);
      request.onupgradeneeded = () => upgrade(request.result);
      request.onsuccess = () => {
        clearTimeout(timer);
        const db = request.result;
        if (abandoned) return db.close();
        // Przeglądarka zamknęła bazę (iOS po tle) albo inna karta ją aktualizuje.
        db.onclose = forget;
        db.onversionchange = () => {
          forget();
          db.close();
        };
        resolve(db);
      };
      request.onerror = () => {
        clearTimeout(timer);
        reject(request.error);
      };
    });
    connection = opening;
    opening.catch(forget);
    return opening;
  }

  function forget(): void {
    connection = null;
  }

  /**
   * Jedna transakcja. `work` zleca operacje od razu i zwraca odczyt wyniku,
   * wywoływany po zatwierdzeniu.
   */
  return async function transaction<T>(
    stores: string[],
    mode: IDBTransactionMode,
    work: (tx: IDBTransaction) => () => T,
  ): Promise<T> {
    let tx: IDBTransaction;
    try {
      tx = (await open()).transaction(stores, mode);
    } catch {
      // Zamknięte połączenie: jedna próba na świeżym.
      forget();
      tx = (await open()).transaction(stores, mode);
    }
    return new Promise<T>((resolve, reject) => {
      const fail = () => reject(tx.error ?? new Error("Transakcja przerwana"));
      tx.onerror = fail;
      tx.onabort = fail;
      try {
        const result = work(tx);
        tx.oncomplete = () => resolve(result());
      } catch (error) {
        tx.abort();
        reject(error);
      }
    });
  };
}
