/**
 * Read-only access to the classes in this browser, for the student display.
 *
 * The display must never write anything, and must not even bring the
 * database into existence. Opening IndexedDB the ordinary way does both: it
 * creates the database, at a version, with its stores, if it is not there.
 * So this reader:
 *
 * - opens the database without asking for a version, so it never upgrades it;
 * - if the database does not exist yet, abandons the opening before anything
 *   is created, and reports "no classes here" instead;
 * - only ever starts read-only transactions;
 * - exposes `getWorkspace` and nothing else.
 *
 * No network request is made here.
 */
import { DB_NAME } from './idb-store';
import { migrateWorkspace, type Workspace } from './schema';
import type { WorkspaceStore } from './store';

export type ReadOnlyStore = Pick<WorkspaceStore, 'getWorkspace'> & { close(): void };

/** Thrown when this browser holds no RingWheel classes at all. Nothing was created. */
export class NoClassesHereError extends Error {
  constructor() {
    super('This browser has no RingWheel classes.');
    this.name = 'NoClassesHereError';
  }
}

const request = <T>(req: IDBRequest<T>): Promise<T> =>
  new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('The browser could not read its storage.'));
  });

/**
 * Open the existing database for reading. Never creates, upgrades or writes it.
 * `onLost` is called if another tab deletes or upgrades the database while it is open.
 */
export function openReadOnly(factory: IDBFactory, name = DB_NAME, onLost?: () => void): Promise<ReadOnlyStore> {
  return new Promise((resolve, reject) => {
    let req: IDBOpenDBRequest;
    try {
      // No version: an existing database opens as it is, whatever its version.
      req = factory.open(name);
    } catch (err) {
      reject(err);
      return;
    }
    let absent = false;
    req.onupgradeneeded = () => {
      // Only a database that does not exist yet asks to be set up when no version is given.
      // Abandoning the set-up means it is never created.
      absent = true;
      req.transaction?.abort();
    };
    req.onerror = (event) => {
      event.preventDefault();
      reject(absent ? new NoClassesHereError() : (req.error ?? new Error('The browser refused to open its storage.')));
    };
    req.onblocked = () => reject(new Error('Another RingWheel tab is changing the browser storage. Try again in a moment.'));
    req.onsuccess = () => {
      const db = req.result;
      // Let go at once if another tab needs to delete or upgrade the database, and say so.
      db.onversionchange = () => {
        db.close();
        onLost?.();
      };
      if (!db.objectStoreNames.contains('workspaces')) {
        db.close();
        reject(new NoClassesHereError());
        return;
      }
      resolve({
        async getWorkspace(id: string): Promise<Workspace | null> {
          const tx = db.transaction(['workspaces'], 'readonly');
          const found = await request(tx.objectStore('workspaces').get(id));
          return found ? (migrateWorkspace(found as Record<string, unknown>) as unknown as Workspace) : null;
        },
        close: () => db.close(),
      });
    };
  });
}
