/**
 * Imported model files kept on this device, so a deck opens without downloading its model again. A
 * model's file never changes once imported (its id is new each time), so a copy here is never stale.
 * Anything that goes wrong here just means the file is downloaded instead.
 */
const DB_NAME = 'deck-models'
const STORE = 'files'
/** Models kept; the least recently opened go first. */
const KEEP = 6

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1)
    request.onupgradeneeded = () => request.result.createObjectStore(STORE)
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error ?? new Error('IndexedDB unavailable'))
  })
}

function run<T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return open().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const tx = db.transaction(STORE, mode)
        const request = work(tx.objectStore(STORE))
        tx.oncomplete = () => {
          db.close()
          resolve(request.result)
        }
        tx.onerror = tx.onabort = () => {
          db.close()
          reject(tx.error ?? new Error('IndexedDB failed'))
        }
      }),
  )
}

interface Entry {
  bytes: ArrayBuffer
  usedAt: number
}

export async function cachedModel(modelId: string): Promise<ArrayBuffer | null> {
  try {
    const entry = (await run('readonly', (store) => store.get(modelId))) as Entry | undefined
    if (!entry) return null
    void run('readwrite', (store) => store.put({ ...entry, usedAt: Date.now() }, modelId)).catch(() => {})
    return entry.bytes
  } catch {
    return null
  }
}

export async function cacheModel(modelId: string, bytes: ArrayBuffer): Promise<void> {
  try {
    await run('readwrite', (store) => store.put({ bytes, usedAt: Date.now() } satisfies Entry, modelId))
    const keys = (await run('readonly', (store) => store.getAllKeys())) as string[]
    if (keys.length <= KEEP) return
    const entries = await Promise.all(
      keys.map(async (key) => ({ key, usedAt: ((await run('readonly', (s) => s.get(key))) as Entry).usedAt })),
    )
    entries.sort((a, b) => a.usedAt - b.usedAt)
    for (const { key } of entries.slice(0, entries.length - KEEP)) await run('readwrite', (store) => store.delete(key))
  } catch {
    // Private browsing or a full disk: the model is downloaded next time instead.
  }
}
