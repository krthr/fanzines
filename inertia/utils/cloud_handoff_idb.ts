import { draftTransaction } from '~/utils/draft_transaction'

const DB_NAME = 'fanzines-cloud-handoff'
const HANDOFF_TTL_MS = 2 * 60 * 60 * 1000

export type PendingDraftIntent = 'save' | 'publish' | 'remix' | 'owner_remix'

export type PendingCloudDraft = {
  bytes: Uint8Array<ArrayBuffer>
  intent: PendingDraftIntent
  savedAt: number
  guestRevision?: number
  legacy?: boolean
}

export async function savePendingCloudDraft(
  bytes: Uint8Array<ArrayBuffer>,
  intent: PendingDraftIntent,
  guestRevision?: number
): Promise<void> {
  // Only the tab that initiated this redirect should consume its handoff.
  const key = crypto.randomUUID()
  const previous = sessionStorage.getItem(DB_NAME)
  const savedAt = Date.now()
  await draftTransaction(DB_NAME, 'readwrite', (store) => {
    const cursor = store.openCursor()
    cursor.onsuccess = () => {
      const row = cursor.result
      if (!row) return
      if (row.key === previous || savedAt - row.value.savedAt > HANDOFF_TTL_MS) row.delete()
      row.continue()
    }
    store.add({ bytes, intent, savedAt, guestRevision }, key)
    return () => sessionStorage.setItem(DB_NAME, key)
  })
}

export function hasPendingCloudDraft() {
  try {
    return Boolean(sessionStorage.getItem(DB_NAME))
  } catch {
    return false
  }
}

export async function loadPendingCloudDraft(): Promise<PendingCloudDraft | null> {
  const key = sessionStorage.getItem(DB_NAME) ?? 'pending'
  return draftTransaction(DB_NAME, 'readwrite', (store) => {
    let pending: PendingCloudDraft | null = null
    const request = store.get(key)
    request.onsuccess = () => {
      const value = request.result as PendingCloudDraft | undefined
      if (
        !value ||
        !(value.bytes instanceof Uint8Array) ||
        Date.now() - value.savedAt > HANDOFF_TTL_MS
      ) {
        store.delete(key)
        sessionStorage.removeItem(DB_NAME)
        return
      }
      pending = { ...value, legacy: key === 'pending' }
    }
    return () => pending
  })
}

export async function clearPendingCloudDraft(legacy = false): Promise<void> {
  try {
    const key = legacy ? 'pending' : sessionStorage.getItem(DB_NAME)
    if (!key) return
    if (!legacy) sessionStorage.removeItem(DB_NAME)
    await draftTransaction(DB_NAME, 'readwrite', (store) => {
      const request = store.delete(key)
      return () => request.result
    })
  } catch {
    // Storage can be disabled. Never block logout or a completed cloud save.
  }
}
