/** Minimal promise wrapper around IndexedDB. */

const DB_NAME = 'atlas-studio';
/** v2: user accounts (unique email). */
const DB_VERSION = 2;

export const STORES = {
  trips: 'trips',
  settings: 'settings',
  users: 'users',
} as const;

export type StoreName = (typeof STORES)[keyof typeof STORES];

let dbPromise: Promise<IDBDatabase> | null = null;

export function isIndexedDbAvailable(): boolean {
  return typeof indexedDB !== 'undefined';
}

export function openDb(): Promise<IDBDatabase> {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(STORES.trips)) db.createObjectStore(STORES.trips, { keyPath: 'id' });
        if (!db.objectStoreNames.contains(STORES.settings)) db.createObjectStore(STORES.settings);
        if (!db.objectStoreNames.contains(STORES.users)) {
          db.createObjectStore(STORES.users, { keyPath: 'id' }).createIndex('email', 'email', { unique: true });
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
      request.onblocked = () => reject(new Error('IndexedDB is blocked by another tab'));
    });
  }
  return dbPromise;
}

/** Closes the connection so the next call reopens it (used by tests that delete the database). */
export async function closeDb(): Promise<void> {
  if (!dbPromise) return;
  const db = await dbPromise.catch(() => null);
  db?.close();
  dbPromise = null;
}

function wrap<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function store(name: StoreName, mode: IDBTransactionMode): Promise<IDBObjectStore> {
  const db = await openDb();
  return db.transaction(name, mode).objectStore(name);
}

export async function getAll<T>(name: StoreName): Promise<T[]> {
  return wrap((await store(name, 'readonly')).getAll() as IDBRequest<T[]>);
}

export async function get<T>(name: StoreName, key: IDBValidKey): Promise<T | undefined> {
  return wrap((await store(name, 'readonly')).get(key) as IDBRequest<T | undefined>);
}

export async function getByIndex<T>(name: StoreName, index: string, key: IDBValidKey): Promise<T | undefined> {
  return wrap((await store(name, 'readonly')).index(index).get(key) as IDBRequest<T | undefined>);
}

export async function count(name: StoreName): Promise<number> {
  return wrap((await store(name, 'readonly')).count());
}

export async function put<T>(name: StoreName, value: T, key?: IDBValidKey): Promise<void> {
  await wrap((await store(name, 'readwrite')).put(value, key));
}

/**
 * Read-modify-write of one record in a single transaction, so concurrent
 * updates of the same record never overwrite each other. `fn` receives the
 * current value (undefined if missing) and returns the new one; returning
 * undefined deletes the record. If `fn` throws, nothing is written.
 */
export async function update<T>(name: StoreName, key: IDBValidKey, fn: (current: T | undefined) => T | undefined): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(name, 'readwrite');
    const objectStore = tx.objectStore(name);
    let failure: unknown = null;
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(failure ?? tx.error);
    tx.onabort = () => reject(failure ?? tx.error ?? new Error('Transaction aborted'));
    const read = objectStore.get(key);
    read.onsuccess = () => {
      try {
        const next = fn(read.result as T | undefined);
        if (next === undefined) objectStore.delete(key);
        else if (objectStore.keyPath) objectStore.put(next);
        else objectStore.put(next, key);
      } catch (err) {
        failure = err;
        tx.abort();
      }
    };
  });
}

export async function remove(name: StoreName, key: IDBValidKey): Promise<void> {
  await wrap((await store(name, 'readwrite')).delete(key));
}

export async function clear(name: StoreName): Promise<void> {
  await wrap((await store(name, 'readwrite')).clear());
}
