/**
 * Worlds, portal copies and the draft live in IndexedDB: localStorage gives the
 * whole site about 5 MB, one world with its cover takes a few hundred KB.
 *
 * Every entry is also held in memory, so the editor still reads synchronously.
 * Wait for `openVault()` before the first read. Without IndexedDB the entries
 * stay in localStorage.
 */
const DB = "level-kit";
const STORE = "entries";
const OWNED = /^level-kit:(?:world:|portal:|draft$)/;

const entries = new Map<string, string>();
/** Writes on their way to the disk, per key. */
const writing = new Map<string, number>();
const listeners = new Set<(key?: string) => void>();
let db: IDBDatabase | undefined;
let channel: BroadcastChannel | undefined;
let opening: Promise<void> | undefined;

const notify = (key?: string) => listeners.forEach(listener => listener(key));

function connect() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(DB, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

/** Resolves once the transaction is on disk, not when the request succeeds. */
function transact<T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => T, durability: IDBTransactionDurability = "default") {
  return new Promise<T>((resolve, reject) => {
    const tx = db!.transaction(STORE, mode, { durability });
    const result = work(tx.objectStore(STORE));
    tx.oncomplete = () => resolve(result);
    tx.onabort = () => reject(tx.error ?? new Error("storage-aborted"));
  });
}

function legacyEntries() {
  const found = new Map<string, string>();
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      const value = key && OWNED.test(key) && localStorage.getItem(key);
      if (key && value) found.set(key, value);
    }
  } catch { /* Browser storage is optional. */ }
  return found;
}

function savedAt(json: string): string {
  try {
    const value = JSON.parse(json);
    return (value.level ?? value).updatedAt ?? "";
  } catch { return ""; }
}

async function load() {
  const legacy = legacyEntries();
  try {
    db = await connect();
    db.onversionchange = () => db?.close();
    const [keys, values] = await transact("readonly", store => [store.getAllKeys(), store.getAll()] as const);
    keys.result.forEach((key, i) => { if (!writing.has(String(key))) entries.set(String(key), values.result[i]); });
  } catch (error) {
    console.warn("Level Kit keeps worlds in localStorage:", error);
    db = undefined;
  }
  const move = Array.from(legacy).filter(([key, value]) =>
    !writing.has(key) && (!entries.has(key) || savedAt(value) > savedAt(entries.get(key)!)));
  move.forEach(([key, value]) => entries.set(key, value));
  if (db && legacy.size) try {
    await transact("readwrite", store => move.forEach(([key, value]) => store.put(value, key)), "strict");
    // The old copy goes only after the new one is safely on disk.
    legacy.forEach((value, key) => { if (localStorage.getItem(key) === value) localStorage.removeItem(key); });
  } catch (error) { console.error("Level Kit could not move the old worlds:", error); }

  if (typeof window !== "undefined" && typeof BroadcastChannel !== "undefined") {
    channel = new BroadcastChannel("level-kit");
    channel.onmessage = event => void refresh(String(event.data)).catch(error => console.error(error));
  }
  notify();
}

/** Another tab wrote this key. */
async function refresh(key: string) {
  const value = db ? (await transact("readonly", store => store.get(key))).result as string | undefined
    : localStorage.getItem(key) ?? undefined;
  if (writing.has(key)) return;
  if (value === undefined) entries.delete(key);
  else entries.set(key, value);
  notify(key);
}

export function openVault() {
  return opening ??= load();
}

export const readEntry = (key: string) => entries.get(key) ?? null;
export const entryKeys = () => Array.from(entries.keys());

/** `null` removes the entry. Rejects, and restores the old value, when the browser refuses the write. */
export async function writeEntry(key: string, value: string | null) {
  const before = entries.get(key);
  const keep = (next: string | null | undefined) => next == null ? entries.delete(key) : entries.set(key, next);
  keep(value);
  writing.set(key, (writing.get(key) ?? 0) + 1);
  try {
    if (typeof indexedDB !== "undefined" && !db) await openVault();
    if (db) await transact("readwrite", store => { if (value === null) store.delete(key); else store.put(value, key); });
    else if (value !== null) localStorage.setItem(key, value);
    // A copy left by the old version must not bring a removed world back.
    if (value === null) try { localStorage.removeItem(key); } catch { /* Browser storage is optional. */ }
    channel?.postMessage(key);
  } catch (error) {
    if (readEntry(key) === value) keep(before);
    throw error;
  } finally {
    const left = writing.get(key)! - 1;
    if (left) writing.set(key, left);
    else writing.delete(key);
  }
}

/** Hears the first load (no key) and writes from other tabs, never this tab's own. */
export function onVaultChange(listener: (key?: string) => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}
