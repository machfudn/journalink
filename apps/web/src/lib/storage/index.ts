import { Capacitor } from '@capacitor/core';
import type { StorageAdapter } from './adapter.js';
import { IndexedDbStorage } from './indexeddb.js';
import { SqliteStorage } from './sqlite.js';

let storageInstance: StorageAdapter | null = null;

export async function getStorage(): Promise<StorageAdapter> {
  if (storageInstance) return storageInstance;
  storageInstance = Capacitor.isNativePlatform() ? new SqliteStorage() : new IndexedDbStorage();
  await storageInstance.init();
  return storageInstance;
}

export type { StorageAdapter };
