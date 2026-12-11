const DB_NAME = 'fanzines-cloud-handoff'
const DB_VERSION = 1
const STORE_NAME = 'drafts'
const PENDING_KEY = 'pending'
const HANDOFF_TTL_MS = 2 * 60 * 60 * 1000

export type PendingDraftIntent = 'save' | 'publish' | 'remix'

export type PendingCloudDraft = {
  bytes: Uint8Array<ArrayBuffer>
  intent: PendingDraftIntent
  savedAt: number
}

function openHandoffDb(): Promise<IDBDatabase | null> {
  if (typeof window === 'undefined' || !('indexedDB' in window)) {
    return Promise.resolve(null)
  }

  return new Promise((resolve) => {
    const request = window.indexedDB.open(DB_NAME, DB_VERSION)
    request.onupgradeneeded = () => {
      const db = request.result
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME)
      }
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => resolve(null)
  })
}

export async function savePendingCloudDraft(
  bytes: Uint8Array<ArrayBuffer>,
  intent: PendingDraftIntent
): Promise<boolean> {
  const db = await openHandoffDb()
  if (!db) return false

  const record: PendingCloudDraft = {
    bytes,
    intent,
    savedAt: Date.now(),
  }

  return new Promise((resolve) => {
    const tx = db.transaction(STORE_NAME, 'readwrite')
    tx.objectStore(STORE_NAME).put(record, PENDING_KEY)
    tx.oncomplete = () => {
      db.close()
      resolve(true)
    }
    tx.onerror = () => {
      db.close()
      resolve(false)
    }
  })
}

export async function loadPendingCloudDraft(): Promise<PendingCloudDraft | null> {
  const db = await openHandoffDb()
  if (!db) return null

  return new Promise((resolve) => {
    const tx = db.transaction(STORE_NAME, 'readonly')
    const req = tx.objectStore(STORE_NAME).get(PENDING_KEY)
    req.onsuccess = () => {
      db.close()
      const value = req.result as PendingCloudDraft | undefined
      if (!value || !(value.bytes instanceof Uint8Array)) {
        resolve(null)
        return
      }
      if (Date.now() - value.savedAt > HANDOFF_TTL_MS) {
        void clearPendingCloudDraft()
        resolve(null)
        return
      }
      resolve(value)
    }
    req.onerror = () => {
      db.close()
      resolve(null)
    }
  })
}

export async function clearPendingCloudDraft(): Promise<void> {
  const db = await openHandoffDb()
  if (!db) return

  return new Promise((resolve) => {
    const tx = db.transaction(STORE_NAME, 'readwrite')
    tx.objectStore(STORE_NAME).delete(PENDING_KEY)
    tx.oncomplete = () => {
      db.close()
      resolve()
    }
    tx.onerror = () => {
      db.close()
      resolve()
    }
  })
}
