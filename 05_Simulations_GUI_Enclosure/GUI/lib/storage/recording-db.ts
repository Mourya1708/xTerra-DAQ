/**
 * IndexedDB persistence for bounded demonstration recordings.
 * Two object stores: `sessions` (metadata) and `chunks` (1 s data blocks,
 * key [sessionId, index]). Typed arrays are stored natively (structured clone).
 */
import type { RecordingChunk, RecordingSession } from "@/types/daq";

const DB_NAME = "xterra-daq";
const DB_VERSION = 1;

function req<T>(r: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error ?? new Error("Transaction aborted"));
  });
}

let dbPromise: Promise<IDBDatabase> | null = null;

export function openDb(factory: IDBFactory = globalThis.indexedDB): Promise<IDBDatabase> {
  if (!factory) return Promise.reject(new Error("IndexedDB is not available in this environment."));
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const r = factory.open(DB_NAME, DB_VERSION);
    r.onupgradeneeded = () => {
      const db = r.result;
      if (!db.objectStoreNames.contains("sessions")) db.createObjectStore("sessions", { keyPath: "id" });
      if (!db.objectStoreNames.contains("chunks")) db.createObjectStore("chunks", { keyPath: ["sessionId", "index"] });
    };
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => {
      dbPromise = null;
      reject(r.error);
    };
  });
  return dbPromise;
}

/** For tests: forget the cached connection. */
export function _resetDbCache(): void {
  dbPromise = null;
}

export async function putSession(s: RecordingSession): Promise<void> {
  const db = await openDb();
  const tx = db.transaction("sessions", "readwrite");
  tx.objectStore("sessions").put(s);
  await txDone(tx);
}

export async function putChunk(c: RecordingChunk): Promise<void> {
  const db = await openDb();
  const tx = db.transaction("chunks", "readwrite");
  tx.objectStore("chunks").put(c);
  await txDone(tx);
}

export async function listSessions(): Promise<RecordingSession[]> {
  const db = await openDb();
  const tx = db.transaction("sessions", "readonly");
  const all = await req(tx.objectStore("sessions").getAll() as IDBRequest<RecordingSession[]>);
  return all.sort((a, b) => b.createdIso.localeCompare(a.createdIso));
}

export async function getSession(id: string): Promise<RecordingSession | undefined> {
  const db = await openDb();
  const tx = db.transaction("sessions", "readonly");
  return req(tx.objectStore("sessions").get(id) as IDBRequest<RecordingSession | undefined>);
}

export async function getChunks(sessionId: string): Promise<RecordingChunk[]> {
  const db = await openDb();
  const tx = db.transaction("chunks", "readonly");
  const range = IDBKeyRange.bound([sessionId, 0], [sessionId, Number.MAX_SAFE_INTEGER]);
  const list = await req(tx.objectStore("chunks").getAll(range) as IDBRequest<RecordingChunk[]>);
  return list.sort((a, b) => a.index - b.index);
}

export async function deleteSession(id: string): Promise<void> {
  const db = await openDb();
  const tx = db.transaction(["sessions", "chunks"], "readwrite");
  tx.objectStore("sessions").delete(id);
  tx.objectStore("chunks").delete(IDBKeyRange.bound([id, 0], [id, Number.MAX_SAFE_INTEGER]));
  await txDone(tx);
}

export async function renameSession(id: string, name: string): Promise<void> {
  const s = await getSession(id);
  if (!s) throw new Error("Session not found");
  await putSession({ ...s, name });
}

export async function totalStoredBytes(): Promise<number> {
  const sessions = await listSessions();
  return sessions.reduce((a, s) => a + s.bytes, 0);
}
