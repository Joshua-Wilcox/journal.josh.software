export interface QueuedEntryPayload {
  clientId: string;
  moodId: string;
  entryDate: string;
  entryTime: string;
  noteTitle: string;
  noteMarkdown: string;
  templateId: string | null;
  activityIds: string[];
  queuedAt: string;
}

const DB_NAME = 'journal_offline_db';
const STORE_NAME = 'pending_entries';

function openOfflineDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'clientId' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function enqueueOfflineEntry(entry: QueuedEntryPayload): Promise<void> {
  if (typeof indexedDB === 'undefined') return;
  const db = await openOfflineDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(entry);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
}

export async function listOfflineEntries(): Promise<QueuedEntryPayload[]> {
  if (typeof indexedDB === 'undefined') return [];
  const db = await openOfflineDb();
  const rows = await new Promise<QueuedEntryPayload[]>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const req = tx.objectStore(STORE_NAME).getAll();
    req.onsuccess = () => resolve(req.result || []);
    req.onerror = () => reject(req.error);
  });
  db.close();
  return rows;
}

export async function removeOfflineEntry(clientId: string): Promise<void> {
  if (typeof indexedDB === 'undefined') return;
  const db = await openOfflineDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).delete(clientId);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
}

export async function flushOfflineQueue(
  submitFn: (payload: QueuedEntryPayload) => Promise<void>
): Promise<{ synced: number; remaining: number }> {
  const queued = await listOfflineEntries();
  let synced = 0;
  for (const item of queued) {
    try {
      await submitFn(item);
      await removeOfflineEntry(item.clientId);
      synced++;
    } catch {
      break;
    }
  }
  const left = await listOfflineEntries();
  return { synced, remaining: left.length };
}
