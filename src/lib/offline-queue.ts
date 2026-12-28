"use client";

// ponytail: offline queue covers drafts, order creates, and KDS status only; payment capture and conflict resolution require online connection.

const DB_NAME = "restropos-offline";
const DB_VERSION = 1;

export interface OutboxEntry {
  clientId: string;
  kind: "order_create" | "kds_status";
  url: string;
  method: "POST" | "PATCH";
  body: Record<string, unknown>;
  createdAt: number;
  attempts: number;
  lastError?: string;
}

export interface MenuSnapshotRecord<T = unknown> {
  key: "menu";
  menuRev: number;
  savedAt: number;
  data: T;
}

export interface DraftRecord<T = unknown> {
  id: string;
  updatedAt: number;
  data: T;
}

function openOfflineDb(): Promise<IDBDatabase> | null {
  if (typeof window === "undefined" || typeof indexedDB === "undefined") {
    return null;
  }
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains("drafts")) {
        db.createObjectStore("drafts", { keyPath: "id" });
      }
      if (!db.objectStoreNames.contains("meta")) {
        db.createObjectStore("meta", { keyPath: "key" });
      }
      if (!db.objectStoreNames.contains("outbox")) {
        db.createObjectStore("outbox", { keyPath: "clientId" });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function runTx<T>(
  storeName: string,
  mode: IDBTransactionMode,
  fn: (store: IDBObjectStore) => IDBRequest<T>
): Promise<T | undefined> {
  const dbPromise = openOfflineDb();
  if (!dbPromise) return Promise.resolve(undefined);
  return dbPromise.then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const tx = db.transaction(storeName, mode);
        const store = tx.objectStore(storeName);
        const req = fn(store);
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      })
  );
}

export async function saveDraft<T>(id: string, data: T): Promise<void> {
  await runTx("drafts", "readwrite", (store) =>
    store.put({ id, updatedAt: Date.now(), data } satisfies DraftRecord<T>)
  );
}

export async function loadDraft<T>(id: string): Promise<DraftRecord<T> | undefined> {
  return runTx<DraftRecord<T>>("drafts", "readonly", (store) => store.get(id));
}

export async function clearDraft(id: string): Promise<void> {
  await runTx("drafts", "readwrite", (store) => store.delete(id));
}

export async function saveMenuSnapshot<T>(menuRev: number, data: T): Promise<void> {
  await runTx("meta", "readwrite", (store) =>
    store.put({
      key: "menu",
      menuRev,
      savedAt: Date.now(),
      data,
    } satisfies MenuSnapshotRecord<T>)
  );
}

export async function loadMenuSnapshot<T>(): Promise<MenuSnapshotRecord<T> | undefined> {
  return runTx<MenuSnapshotRecord<T>>("meta", "readonly", (store) => store.get("menu"));
}

export function createClientId(prefix = "id"): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

export async function enqueueOutbox(entry: Omit<OutboxEntry, "attempts">): Promise<void> {
  await runTx("outbox", "readwrite", (store) =>
    store.put({ ...entry, attempts: 0 } satisfies OutboxEntry)
  );
}

export async function listOutbox(): Promise<OutboxEntry[]> {
  const rows = await runTx<OutboxEntry[]>("outbox", "readonly", (store) => store.getAll());
  return (rows ?? []).sort((a, b) => a.createdAt - b.createdAt);
}

export async function removeOutbox(clientId: string): Promise<void> {
  await runTx("outbox", "readwrite", (store) => store.delete(clientId));
}

export async function updateOutboxEntry(entry: OutboxEntry): Promise<void> {
  await runTx("outbox", "readwrite", (store) => store.put(entry));
}

export interface ReplayResult {
  synced: number;
  remaining: number;
  failedPermanent: number;
}

export async function replayOutbox(): Promise<ReplayResult> {
  const entries = await listOutbox();
  let synced = 0;
  let failedPermanent = 0;

  for (const entry of entries) {
    try {
      const response = await fetch(entry.url, {
        method: entry.method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(entry.body),
      });

      if (response.ok) {
        await removeOutbox(entry.clientId);
        synced += 1;
        continue;
      }

      if (response.status >= 400 && response.status < 500 && response.status !== 401 && response.status !== 429) {
        await removeOutbox(entry.clientId);
        failedPermanent += 1;
        continue;
      }

      await updateOutboxEntry({
        ...entry,
        attempts: entry.attempts + 1,
        lastError: `HTTP ${response.status}`,
      });
      break;
    } catch (err) {
      await updateOutboxEntry({
        ...entry,
        attempts: entry.attempts + 1,
        lastError: err instanceof Error ? err.message : "Network error",
      });
      break;
    }
  }

  const remaining = (await listOutbox()).length;
  return { synced, remaining, failedPermanent };
}
