/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

const DB_NAME = 'flowlens_db';
const DB_VERSION = 2;

let dbPromise: Promise<IDBDatabase> | null = null;

export function openDB(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = event => {
      const db = (event.target as IDBOpenDBRequest).result;

      if (!db.objectStoreNames.contains('workflows')) {
        db.createObjectStore('workflows', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('categories')) {
        db.createObjectStore('categories', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('tags')) {
        const tagStore = db.createObjectStore('tags', { keyPath: 'id' });
        tagStore.createIndex('categoryId', 'categoryId', { unique: false });
      }
      if (!db.objectStoreNames.contains('workflow_tags')) {
        const wfTagStore = db.createObjectStore('workflow_tags', { keyPath: ['workflowId', 'tagId'] });
        wfTagStore.createIndex('workflowId', 'workflowId', { unique: false });
        wfTagStore.createIndex('tagId', 'tagId', { unique: false });
      }
      if (!db.objectStoreNames.contains('assets')) {
        db.createObjectStore('assets', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('workflow_assets')) {
        const wfAssetStore = db.createObjectStore('workflow_assets', { keyPath: ['workflowId', 'assetId'] });
        wfAssetStore.createIndex('workflowId', 'workflowId', { unique: false });
        wfAssetStore.createIndex('assetId', 'assetId', { unique: false });
      }
      if (!db.objectStoreNames.contains('workflow_notes')) {
        db.createObjectStore('workflow_notes', { keyPath: 'workflowId' });
      }
      if (!db.objectStoreNames.contains('workflow_layouts')) {
        db.createObjectStore('workflow_layouts', { keyPath: 'workflowId' });
      }
      if (!db.objectStoreNames.contains('workflow_versions')) {
        const versionStore = db.createObjectStore('workflow_versions', { keyPath: 'id' });
        versionStore.createIndex('workflowId', 'workflowId', { unique: false });
      }
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

  return dbPromise;
}

export async function getStore(
  storeName: string,
  mode: IDBTransactionMode = 'readonly'
): Promise<{ store: IDBObjectStore; tx: IDBTransaction }> {
  const db = await openDB();
  const tx = db.transaction(storeName, mode);
  return { store: tx.objectStore(storeName), tx };
}

export function reqToPromise<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export function txToPromise(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

export const ALL_BACKUP_STORE_NAMES = [
  'categories',
  'tags',
  'workflows',
  'workflow_tags',
  'assets',
  'workflow_assets',
  'workflow_notes',
  'workflow_layouts',
  'workflow_versions'
];
