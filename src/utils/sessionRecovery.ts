const DATABASE_NAME = 'brynetic-session-recovery';
const DATABASE_VERSION = 1;
const SNAPSHOT_STORE = 'snapshots';
const SNAPSHOT_ID = 'latest';
const APP_STORAGE_PREFIX = 'sanctuary_live_';
const OUTPUT_SNAPSHOT_KEY = 'brynetic_live_output_snapshot_v1';

interface RecoverySnapshot {
  savedAt: number;
  entries: Record<string, string>;
}

function openRecoveryDatabase(): Promise<IDBDatabase> {
  if (!globalThis.indexedDB) {
    return Promise.reject(new Error('IndexedDB is unavailable for session recovery.'));
  }

  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE_NAME, DATABASE_VERSION);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(SNAPSHOT_STORE)) {
        request.result.createObjectStore(SNAPSHOT_STORE);
      }
    };
    request.onsuccess = () => {
      request.result.onversionchange = () => request.result.close();
      resolve(request.result);
    };
    request.onerror = () =>
      reject(request.error ?? new Error('Could not open session recovery storage.'));
    request.onblocked = () =>
      reject(new Error('Session recovery storage is blocked by another app window.'));
  });
}

function readSessionEntries(storage: Storage): Record<string, string> {
  const entries: Record<string, string> = {};
  for (let index = 0; index < storage.length; index += 1) {
    const key = storage.key(index);
    if (
      key &&
      (key.startsWith(APP_STORAGE_PREFIX) || key === OUTPUT_SNAPSHOT_KEY)
    ) {
      const value = storage.getItem(key);
      if (value !== null) entries[key] = value;
    }
  }
  return entries;
}

export async function saveSessionRecoverySnapshot(storage: Storage = localStorage): Promise<void> {
  const snapshot: RecoverySnapshot = {
    savedAt: Date.now(),
    entries: readSessionEntries(storage),
  };
  const database = await openRecoveryDatabase();

  await new Promise<void>((resolve, reject) => {
    const transaction = database.transaction(SNAPSHOT_STORE, 'readwrite');
    transaction.objectStore(SNAPSHOT_STORE).put(snapshot, SNAPSHOT_ID);
    transaction.oncomplete = () => resolve();
    transaction.onabort = () =>
      reject(transaction.error ?? new Error('Session recovery snapshot was aborted.'));
    transaction.onerror = () =>
      reject(transaction.error ?? new Error('Could not save the session recovery snapshot.'));
  }).finally(() => database.close());
}

export async function restoreMissingSessionEntries(
  storage: Storage = localStorage
): Promise<number> {
  const database = await openRecoveryDatabase();
  const snapshot = await new Promise<RecoverySnapshot | undefined>((resolve, reject) => {
    const transaction = database.transaction(SNAPSHOT_STORE, 'readonly');
    const request = transaction.objectStore(SNAPSHOT_STORE).get(SNAPSHOT_ID);
    request.onsuccess = () => resolve(request.result as RecoverySnapshot | undefined);
    request.onerror = () =>
      reject(request.error ?? new Error('Could not read the session recovery snapshot.'));
    transaction.onabort = () =>
      reject(transaction.error ?? new Error('Session recovery read was aborted.'));
  }).finally(() => database.close());

  if (!snapshot || !snapshot.entries || typeof snapshot.entries !== 'object') return 0;

  let restored = 0;
  for (const [key, value] of Object.entries(snapshot.entries)) {
    if (
      (key.startsWith(APP_STORAGE_PREFIX) || key === OUTPUT_SNAPSHOT_KEY) &&
      typeof value === 'string' &&
      storage.getItem(key) === null
    ) {
      storage.setItem(key, value);
      restored += 1;
    }
  }
  return restored;
}
