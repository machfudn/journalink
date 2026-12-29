import { Capacitor } from '@capacitor/core';
import type { StorageAdapter } from './adapter.js';

let storageInstance: StorageAdapter | null = null;

export async function getStorage(): Promise<StorageAdapter> {
  if (storageInstance) return storageInstance;
  if (Capacitor.isNativePlatform()) {
    const { SqliteStorage } = await import('./sqlite.js');
    storageInstance = new SqliteStorage();
  } else {
    const { IndexedDbStorage } = await import('./indexeddb.js');
    storageInstance = new IndexedDbStorage();
  }
  await storageInstance.init();
  return storageInstance;
}

export type { StorageAdapter };
