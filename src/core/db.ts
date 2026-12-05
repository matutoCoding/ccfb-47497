/**
 * IndexedDB 持久层：drafts / stones / knives / heightFields / orders 五个对象仓。
 * 高度场（Float32Array 等 TypedArray）由结构化克隆直接存储，钤印图以 PNG dataURL 存档。
 */
import type { DraftDesign, HeightField, KnifeProfile, Order, Stone } from './types';

const DB_NAME = 'seal-studio-db';
const DB_VERSION = 1;

export const STORES = {
  drafts: 'drafts',
  stones: 'stones',
  knives: 'knives',
  heightFields: 'heightFields',
  orders: 'orders',
  meta: 'meta',
} as const;

let dbPromise: Promise<IDBDatabase> | null = null;

export function openDB(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORES.drafts)) db.createObjectStore(STORES.drafts, { keyPath: 'id' });
      if (!db.objectStoreNames.contains(STORES.stones)) db.createObjectStore(STORES.stones, { keyPath: 'id' });
      if (!db.objectStoreNames.contains(STORES.knives)) db.createObjectStore(STORES.knives, { keyPath: 'id' });
      if (!db.objectStoreNames.contains(STORES.heightFields)) db.createObjectStore(STORES.heightFields, { keyPath: 'params.draftId' });
      if (!db.objectStoreNames.contains(STORES.orders)) db.createObjectStore(STORES.orders, { keyPath: 'id' });
      if (!db.objectStoreNames.contains(STORES.meta)) db.createObjectStore(STORES.meta);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

function tx<T>(store: string, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return openDB().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const t = db.transaction(store, mode);
        const req = fn(t.objectStore(store));
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      }),
  );
}

export async function put<T>(store: string, value: T): Promise<T> {
  await tx(store, 'readwrite', (s) => s.put(value as unknown as object));
  return value;
}

export async function getAll<T>(store: string): Promise<T[]> {
  return tx(store, 'readonly', (s) => s.getAll() as IDBRequest<T[]>);
}

export async function get<T>(store: string, key: IDBValidKey): Promise<T | undefined> {
  return tx(store, 'readonly', (s) => s.get(key) as IDBRequest<T | undefined>);
}

export async function remove(store: string, key: IDBValidKey): Promise<void> {
  await tx(store, 'readwrite', (s) => s.delete(key));
}

export async function clearStore(store: string): Promise<void> {
  await tx(store, 'readwrite', (s) => s.clear());
}

/** 一次性写入（批量种子数据用） */
export async function bulkPut<T>(store: string, values: T[]): Promise<void> {
  const db = await openDB();
  await new Promise<void>((resolve, reject) => {
    const t = db.transaction(store, 'readwrite');
    const s = t.objectStore(store);
    for (const v of values) s.put(v as unknown as object);
    t.oncomplete = () => resolve();
    t.onerror = () => reject(t.error);
  });
}

// ---- 业务实体的便捷读写 ----
export const db = {
  drafts: {
    all: () => getAll<DraftDesign>(STORES.drafts),
    save: (d: DraftDesign) => put(STORES.drafts, d),
    get: (id: string) => get<DraftDesign>(STORES.drafts, id),
    remove: (id: string) => remove(STORES.drafts, id),
  },
  stones: {
    all: () => getAll<Stone>(STORES.stones),
    save: (d: Stone) => put(STORES.stones, d),
    remove: (id: string) => remove(STORES.stones, id),
  },
  knives: {
    all: () => getAll<KnifeProfile>(STORES.knives),
    save: (d: KnifeProfile) => put(STORES.knives, d),
    remove: (id: string) => remove(STORES.knives, id),
  },
  heightFields: {
    all: () => getAll<HeightField>(STORES.heightFields),
    save: (h: HeightField) => put(STORES.heightFields, h),
    byDraft: (draftId: string) => get<HeightField>(STORES.heightFields, draftId),
    remove: (draftId: string) => remove(STORES.heightFields, draftId),
  },
  orders: {
    all: () => getAll<Order>(STORES.orders),
    save: (o: Order) => put(STORES.orders, o),
    get: (id: string) => get<Order>(STORES.orders, id),
    remove: (id: string) => remove(STORES.orders, id),
  },
};

export function uid(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.floor(Math.random() * 1e6).toString(36)}`;
}
