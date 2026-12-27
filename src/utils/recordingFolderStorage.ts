const DATABASE_NAME = 'brynetic-recording-folder';
const DATABASE_VERSION = 1;
const HANDLE_STORE = 'handles';
const SELECTED_HANDLE_KEY = 'selected';

function openFolderDatabase(): Promise<IDBDatabase> {
  if (!globalThis.indexedDB) {
    return Promise.reject(new Error('IndexedDB is unavailable for saving the recording folder.'));
  }

  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE_NAME, DATABASE_VERSION);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(HANDLE_STORE)) {
        request.result.createObjectStore(HANDLE_STORE);
      }
    };
    request.onsuccess = () => {
      request.result.onversionchange = () => request.result.close();
      resolve(request.result);
    };
    request.onerror = () =>
      reject(request.error ?? new Error('Could not open recording-folder storage.'));
    request.onblocked = () =>
      reject(new Error('Recording-folder storage is blocked by another app window.'));
  });
}

async function runHandleRequest<T>(
  mode: IDBTransactionMode,
  operation: (store: IDBObjectStore) => IDBRequest<T>
): Promise<T> {
  const database = await openFolderDatabase();
  return new Promise<T>((resolve, reject) => {
    const transaction = database.transaction(HANDLE_STORE, mode);
    const request = operation(transaction.objectStore(HANDLE_STORE));
    let result!: T;
    request.onsuccess = () => {
      result = request.result;
    };
    request.onerror = () => {
      database.close();
      reject(request.error ?? new Error('Recording-folder storage request failed.'));
    };
    transaction.oncomplete = () => {
      database.close();
      resolve(result);
    };
    transaction.onabort = () => {
      database.close();
      reject(transaction.error ?? new Error('Recording-folder storage was aborted.'));
    };
    transaction.onerror = () => {
      database.close();
      reject(transaction.error ?? new Error('Recording-folder storage failed.'));
    };
  });
}

export async function saveRecordingFolderHandle(
  handle: FileSystemDirectoryHandle
): Promise<void> {
  await runHandleRequest<IDBValidKey>(
    'readwrite',
    (store) => store.put(handle, SELECTED_HANDLE_KEY)
  );
}

export async function loadRecordingFolderHandle(): Promise<FileSystemDirectoryHandle | undefined> {
  return runHandleRequest<FileSystemDirectoryHandle | undefined>(
    'readonly',
    (store) => store.get(SELECTED_HANDLE_KEY)
  );
}
