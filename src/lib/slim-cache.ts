// A copy of the short days (day_slim, about 19 MB for every day) kept in this browser (IndexedDB), so a later visit asks Supabase only for the days that changed
// since the copy was made. Every failure here (storage blocked, full, private window) just means "no copy": the caller reads from Supabase as before.
// The copy belongs to one signed-in person and is wiped on sign-out (the app signs out after 15 idle minutes because the computers can be shared).
// The rules for trusting it are in slim-cache-plan.ts. Off switch: NEXT_PUBLIC_SLIM_CACHE=off.
import type { CachedDay } from "@/lib/slim-cache-plan";

export const SLIM_CACHE_ON = process.env.NEXT_PUBLIC_SLIM_CACHE !== "off";

const DB = "grn-slim-cache";
const VERSION = 1;
const DAYS = "days";
const META = "meta";
const SCHEMA = 2; // bump when the shape of a short day changes, so old copies are thrown away

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") return reject(new Error("no IndexedDB"));
    const req = indexedDB.open(DB, VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(DAYS)) db.createObjectStore(DAYS, { keyPath: "id" });
      if (!db.objectStoreNames.contains(META)) db.createObjectStore(META);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

const done = (tx: IDBTransaction) =>
  new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
const asPromise = <T,>(r: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });

/** The copy of this person's short days, or an empty map (no copy, another person's copy, an old shape, or any error). */
export async function readSlimCache<D>(userId: string): Promise<Map<string, CachedDay<D>>> {
  if (!SLIM_CACHE_ON || !userId) return new Map();
  try {
    const db = await open();
    try {
      const tx = db.transaction([DAYS, META], "readonly");
      const meta = (await asPromise(tx.objectStore(META).get("owner"))) as { user: string; schema: number } | undefined;
      if (!meta || meta.user !== userId || meta.schema !== SCHEMA) return new Map();
      const rows = (await asPromise(tx.objectStore(DAYS).getAll())) as CachedDay<D>[];
      return new Map(rows.map((r) => [r.id, r]));
    } finally {
      db.close();
    }
  } catch {
    return new Map();
  }
}

/** Replaces the copy with these days (or, with `keep`, adds them to it) and drops `drop`. Never throws. */
export async function writeSlimCache<D>(userId: string, rows: readonly CachedDay<D>[], opts: { replace?: boolean; drop?: readonly string[] } = {}): Promise<void> {
  if (!SLIM_CACHE_ON || !userId) return;
  try {
    const db = await open();
    try {
      const tx = db.transaction([DAYS, META], "readwrite");
      const days = tx.objectStore(DAYS);
      if (opts.replace) days.clear();
      for (const r of rows) days.put(r);
      for (const id of opts.drop ?? []) days.delete(id);
      tx.objectStore(META).put({ user: userId, schema: SCHEMA }, "owner");
      await done(tx);
    } finally {
      db.close();
    }
  } catch {
    /* storage full or blocked: the next visit reads from Supabase */
  }
}

/** Wipes the copy (sign-out). Never throws. */
export async function clearSlimCache(): Promise<void> {
  try {
    const db = await open();
    try {
      const tx = db.transaction([DAYS, META], "readwrite");
      tx.objectStore(DAYS).clear();
      tx.objectStore(META).clear();
      await done(tx);
    } finally {
      db.close();
    }
  } catch {
    /* nothing to wipe */
  }
}
