import type { PackedLut } from './lut';

/**
 * Loaded LUTs, kept in this browser's IndexedDB (a few hundred KB each, far past what
 * localStorage holds). Nothing here leaves the browser. Browser-side only.
 */

export interface StoredLut {
  /** Short and stable: what a layer stores and a link carries. */
  id: string;
  name: string;
  group: string;
  /** The file it came from, so loading it again replaces it instead of adding a copy. */
  file: string;
  added: number;
  lut: PackedLut;
}

const DB = 'cores-luts';
const STORE = 'luts';

let opening: Promise<IDBDatabase> | null = null;
function db(): Promise<IDBDatabase> {
  opening ??= new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: 'id' });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return opening;
}

async function run<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T> | void): Promise<T | undefined> {
  const d = await db();
  return new Promise((resolve, reject) => {
    const tx = d.transaction(STORE, mode);
    const req = fn(tx.objectStore(STORE));
    tx.oncomplete = () => resolve(req ? req.result : undefined);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

/** Every loaded LUT, by group then name. */
export async function allLuts(): Promise<StoredLut[]> {
  const list = ((await run('readonly', (s) => s.getAll())) ?? []) as StoredLut[];
  return list.sort((a, b) => a.group.localeCompare(b.group) || a.name.localeCompare(b.name, undefined, { numeric: true }));
}

export async function putLuts(list: StoredLut[]) {
  await run('readwrite', (s) => {
    for (const l of list) s.put(l);
  });
}

export async function deleteLut(id: string) {
  await run('readwrite', (s) => s.delete(id));
}

/** A new id: "u" and six base-36 characters. */
export const newLutId = () => 'u' + Math.random().toString(36).slice(2, 8).padEnd(6, '0');
