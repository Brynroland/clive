const DATABASE_NAME = 'brynetic-video-playlists';
const DATABASE_VERSION = 1;
const VIDEO_STORE = 'videos';
const OPFS_DIRECTORY = 'brynetic-media';
const MEDIA_FILE_MAGIC = [0x42, 0x43, 0x4c, 0x4d];

function mediaFileName(storageId: string): string {
  if (!/^[a-zA-Z0-9_-]+$/.test(storageId)) {
    throw new Error('The media storage identifier is invalid.');
  }
  return `${storageId}.media`;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function openPlaylistDatabase(): Promise<IDBDatabase> {
  if (!globalThis.indexedDB) {
    return Promise.reject(new Error('Browser storage is unavailable for video playlists.'));
  }

  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE_NAME, DATABASE_VERSION);
    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains(VIDEO_STORE)) {
        database.createObjectStore(VIDEO_STORE);
      }
    };
    request.onsuccess = () => {
      request.result.onversionchange = () => request.result.close();
      resolve(request.result);
    };
    request.onerror = () =>
      reject(request.error ?? new Error('Could not open video playlist storage.'));
    request.onblocked = () =>
      reject(new Error('Video playlist storage is blocked by another app window.'));
  });
}

async function runVideoStoreRequest<T>(
  mode: IDBTransactionMode,
  operation: (store: IDBObjectStore) => IDBRequest<T>
): Promise<T> {
  const database = await openPlaylistDatabase();
  return new Promise<T>((resolve, reject) => {
    const transaction = database.transaction(VIDEO_STORE, mode);
    const request = operation(transaction.objectStore(VIDEO_STORE));
    let result!: T;
    request.onsuccess = () => {
      result = request.result;
    };
    request.onerror = () => {
      database.close();
      reject(request.error ?? new Error('Video playlist storage operation failed.'));
    };
    transaction.oncomplete = () => {
      database.close();
      resolve(result);
    };
    transaction.onabort = () => {
      database.close();
      reject(transaction.error ?? new Error('Video playlist storage operation was aborted.'));
    };
    transaction.onerror = () => {
      database.close();
      reject(transaction.error ?? new Error('Video playlist storage operation failed.'));
    };
  });
}

async function saveToOriginPrivateFileSystem(storageId: string, blob: Blob): Promise<void> {
  const storage = navigator.storage;
  if (!storage || typeof storage.getDirectory !== 'function') {
    throw new Error('Persistent file storage is not available in this browser.');
  }
  const root = await storage.getDirectory();
  const directory = await root.getDirectoryHandle(OPFS_DIRECTORY, { create: true });
  const file = await directory.getFileHandle(mediaFileName(storageId), { create: true });
  const writable = await file.createWritable();
  const mimeBytes = new TextEncoder().encode(blob.type);
  const header = new Uint8Array(8);
  header.set(MEDIA_FILE_MAGIC);
  new DataView(header.buffer).setUint32(4, mimeBytes.byteLength);
  const storedBlob = new Blob([header, mimeBytes, blob]);
  try {
    await writable.write(storedBlob);
    await writable.close();
  } catch (error) {
    try {
      await writable.abort();
    } catch (abortError) {
      throw new Error(
        `Could not write media (${errorMessage(error)}); cleanup also failed (${errorMessage(abortError)}).`
      );
    }
    throw error;
  }
}

async function loadFromOriginPrivateFileSystem(storageId: string): Promise<Blob | undefined> {
  const storage = navigator.storage;
  if (!storage || typeof storage.getDirectory !== 'function') return undefined;
  const root = await storage.getDirectory();
  let directory: FileSystemDirectoryHandle;
  try {
    directory = await root.getDirectoryHandle(OPFS_DIRECTORY);
  } catch (error) {
    if (error instanceof DOMException && error.name === 'NotFoundError') return undefined;
    throw error;
  }
  try {
    const file = await directory.getFileHandle(mediaFileName(storageId));
    const storedFile = await file.getFile();
    if (storedFile.size < 8) {
      throw new Error(`Stored media “${storageId}” has an invalid file header.`);
    }
    const header = new Uint8Array(await storedFile.slice(0, 8).arrayBuffer());
    if (!MEDIA_FILE_MAGIC.every((byte, index) => header[index] === byte)) {
      throw new Error(`Stored media “${storageId}” has an unrecognized file format.`);
    }
    const mimeLength = new DataView(header.buffer).getUint32(4);
    const contentOffset = 8 + mimeLength;
    if (contentOffset > storedFile.size) {
      throw new Error(`Stored media “${storageId}” has incomplete metadata.`);
    }
    const mimeType = await storedFile.slice(8, contentOffset).text();
    return new Blob([storedFile.slice(contentOffset)], { type: mimeType });
  } catch (error) {
    if (error instanceof DOMException && error.name === 'NotFoundError') return undefined;
    throw error;
  }
}

async function deleteFromOriginPrivateFileSystem(storageId: string): Promise<void> {
  const storage = navigator.storage;
  if (!storage || typeof storage.getDirectory !== 'function') return;
  const root = await storage.getDirectory();
  let directory: FileSystemDirectoryHandle;
  try {
    directory = await root.getDirectoryHandle(OPFS_DIRECTORY);
  } catch (error) {
    if (error instanceof DOMException && error.name === 'NotFoundError') return;
    throw error;
  }
  try {
    await directory.removeEntry(mediaFileName(storageId));
  } catch (error) {
    if (error instanceof DOMException && error.name === 'NotFoundError') return;
    throw error;
  }
}

async function saveMediaBlob(storageId: string, blob: Blob): Promise<void> {
  let fileSystemError: unknown;
  try {
    await saveToOriginPrivateFileSystem(storageId, blob);
    return;
  } catch (error) {
    fileSystemError = error;
  }

  try {
    await runVideoStoreRequest('readwrite', (store) => store.put(blob, storageId));
  } catch (databaseError) {
    throw new Error(
      `Could not persist media. File storage: ${errorMessage(fileSystemError)} IndexedDB: ${errorMessage(databaseError)}`
    );
  }
}

async function loadMediaBlob(storageId: string): Promise<Blob | undefined> {
  let fileSystemError: unknown;
  try {
    const file = await loadFromOriginPrivateFileSystem(storageId);
    if (file) return file;
  } catch (error) {
    fileSystemError = error;
  }

  try {
    const blob = await runVideoStoreRequest<Blob | undefined>(
      'readonly',
      (store) => store.get(storageId)
    );
    if (blob) return blob;
  } catch (databaseError) {
    if (fileSystemError) {
      throw new Error(
        `Could not read stored media. File storage: ${errorMessage(fileSystemError)} IndexedDB: ${errorMessage(databaseError)}`
      );
    }
    throw databaseError;
  }
  if (fileSystemError) {
    throw new Error(`Could not read stored media: ${errorMessage(fileSystemError)}`);
  }
  return undefined;
}

async function deleteMediaBlob(storageId: string): Promise<void> {
  const failures: string[] = [];
  try {
    await deleteFromOriginPrivateFileSystem(storageId);
  } catch (error) {
    failures.push(`file storage: ${errorMessage(error)}`);
  }
  try {
    await runVideoStoreRequest('readwrite', (store) => store.delete(storageId));
  } catch (error) {
    failures.push(`IndexedDB: ${errorMessage(error)}`);
  }
  if (failures.length > 0) {
    throw new Error(`Could not remove stored media (${failures.join('; ')}).`);
  }
}

export async function savePlaylistVideo(storageId: string, file: Blob): Promise<void> {
  await saveMediaBlob(storageId, file);
}

export async function loadPlaylistVideo(storageId: string): Promise<Blob | undefined> {
  return loadMediaBlob(storageId);
}

export async function deletePlaylistVideo(storageId: string): Promise<void> {
  await deleteMediaBlob(storageId);
}

export async function saveInputAsset(assetId: string, file: Blob): Promise<void> {
  await saveMediaBlob(assetId, file);
}

export async function loadInputAsset(assetId: string): Promise<Blob | undefined> {
  return loadMediaBlob(assetId);
}

export async function deleteInputAsset(assetId: string): Promise<void> {
  await deleteMediaBlob(assetId);
}
