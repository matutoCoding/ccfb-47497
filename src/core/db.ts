import type { OrderRecord } from './types.ts';

const DB_NAME = 'seal-studio-db';
const DB_VERSION = 1;
const STORE = 'orders';

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) {
        const os = db.createObjectStore(STORE, { keyPath: 'id', autoIncrement: true });
        os.createIndex('createdAt', 'createdAt');
        os.createIndex('orderNo', 'orderNo', { unique: true });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function tx<T>(
  mode: IDBTransactionMode,
  fn: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  return openDb().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const t = db.transaction(STORE, mode);
        const req = fn(t.objectStore(STORE));
        req.onsuccess = () => {
          t.oncomplete = () => {
            db.close();
            resolve(req.result);
          };
        };
        req.onerror = () => {
          db.close();
          reject(req.error);
        };
      }),
  );
}

export async function saveOrder(record: OrderRecord): Promise<number> {
  return tx('readwrite', (store) => store.add(record) as IDBRequest<number>);
}

export async function listOrders(): Promise<OrderRecord[]> {
  const rows = await tx('readonly', (store) =>
    store.index('createdAt').getAll() as IDBRequest<OrderRecord[]>,
  );
  return rows.reverse();
}

export async function deleteOrder(id: number): Promise<void> {
  await tx('readwrite', (store) => store.delete(id) as IDBRequest<undefined>);
}

export async function countOrders(): Promise<number> {
  return tx('readonly', (store) => store.count() as IDBRequest<number>);
}
