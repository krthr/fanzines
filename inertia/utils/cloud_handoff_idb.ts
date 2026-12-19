import { draftTransaction } from '~/utils/draft_transaction'

const DB_NAME = 'fanzines-cloud-handoff'
const MANUAL_RETRY = 'fanzines-cloud-retry'
const HANDOFF_TTL_MS = 2 * 60 * 60 * 1000

export type EditorIntent = 'save' | 'publish'
export type PendingDraftIntent = EditorIntent | 'remix' | 'owner_remix'
export type PendingCloudDraftStatus = 'pending' | 'signing-in' | 'uploading' | 'failed'
export type PendingCloudDraftFailure = {
  quota: 'images' | 'drafts' | null
  canUpgrade: boolean
  asCopy: boolean
  accountChanged?: boolean
  imageFailure?: boolean
}

export type PendingCloudDraft = {
  key?: string
  bytes: Uint8Array<ArrayBuffer>
  intent: PendingDraftIntent
  savedAt: number
  // Optional cleanup of the old guest slot. Never used to authorize or resume a save.
  guestRevision?: number
  userId?: number
  status?: PendingCloudDraftStatus
  failedSave?: PendingCloudDraftFailure
  legacy?: boolean
}

function tabKey() {
  return sessionStorage.getItem(DB_NAME) ?? sessionStorage.getItem(MANUAL_RETRY)
}

function forgetTabKey(key: string) {
  for (const slot of [DB_NAME, MANUAL_RETRY]) {
    if (sessionStorage.getItem(slot) === key) sessionStorage.removeItem(slot)
  }
}

function expired(record: PendingCloudDraft) {
  return !Number.isFinite(record.savedAt) || Date.now() - record.savedAt >= HANDOFF_TTL_MS
}

export async function savePendingCloudDraft(
  bytes: Uint8Array<ArrayBuffer>,
  intent: PendingDraftIntent,
  guestRevision?: number
): Promise<string> {
  // Only the tab that initiated this redirect should consume its handoff.
  // flow-allow cryptography.md: the browser needs a random tab key before it can contact the server.
  const key = crypto.randomUUID()
  const previous = tabKey()
  const savedAt = Date.now()
  await draftTransaction(DB_NAME, 'readwrite', (store) => {
    const cursor = store.openCursor()
    cursor.onsuccess = () => {
      const row = cursor.result
      if (!row) return
      if (expired(row.value)) row.delete()
      row.continue()
    }
    const status = intent === 'save' || intent === 'publish' ? 'signing-in' : 'pending'
    store.add({ bytes, intent, savedAt, status, guestRevision }, key)
    return () => undefined
  })
  try {
    sessionStorage.setItem(DB_NAME, key)
  } catch (error) {
    await deleteSnapshot(key)
    throw error
  }
  if (previous) {
    forgetTabKey(previous)
    void deleteSnapshot(previous).catch(() => {})
  }
  return key
}

export async function loadPendingCloudDraft(
  expectedKey?: string
): Promise<PendingCloudDraft | 'expired' | null> {
  const key = tabKey() ?? 'pending'
  if (expectedKey && expectedKey !== key) return null
  return draftTransaction(DB_NAME, 'readwrite', (store) => {
    let pending: PendingCloudDraft | 'expired' | null = null
    const request = store.get(key)
    request.onsuccess = () => {
      const value = request.result as PendingCloudDraft | undefined
      if (!value || !(value.bytes instanceof Uint8Array) || expired(value)) {
        if (value) store.delete(key)
        if (key !== 'pending' && tabKey() === key) {
          forgetTabKey(key)
          pending = 'expired'
        }
        return
      }
      const isLegacy = key === 'pending'
      pending = { ...value, key: isLegacy ? undefined : key, legacy: isLegacy }
      if (sessionStorage.getItem(MANUAL_RETRY) === key) pending.status = 'failed'
    }
    return () => pending
  })
}

export async function updatePendingCloudDraft(
  key: string,
  patch: { userId: number; status: 'uploading' | 'failed'; failedSave?: PendingCloudDraftFailure }
): Promise<boolean> {
  try {
    if (tabKey() !== key) return false
    return await draftTransaction(DB_NAME, 'readwrite', (store) => {
      let updated = false
      const request = store.get(key)
      request.onsuccess = () => {
        const value = request.result as PendingCloudDraft | undefined
        if (!value || tabKey() !== key) return
        if (expired(value)) {
          store.delete(key)
          forgetTabKey(key)
          return
        }
        if (
          patch.status === 'uploading' ? value.userId !== undefined : value.userId !== patch.userId
        )
          return
        store.put({ ...value, ...patch }, key)
        updated = true
      }
      return () => updated
    })
  } catch {
    // If IndexedDB cannot record the rejection, move just the opaque pointer
    // to the manual retry slot so reload cannot replay an 'uploading' record.
    if (patch.status === 'failed' && sessionStorage.getItem(DB_NAME) === key) {
      sessionStorage.removeItem(DB_NAME)
      sessionStorage.setItem(MANUAL_RETRY, key)
    }
    return false
  }
}

async function deleteSnapshot(key: string) {
  await draftTransaction(DB_NAME, 'readwrite', (store) => {
    const request = store.delete(key)
    return () => request.result
  })
}

export async function clearPendingCloudDraft(legacy = false, expectedKey?: string): Promise<void> {
  try {
    const key = legacy ? 'pending' : tabKey()
    if (!key) return
    if (!legacy && expectedKey && key !== expectedKey) return
    if (!legacy) forgetTabKey(key)
    await deleteSnapshot(key)
  } catch {
    // Storage can be disabled. Never block logout or a completed cloud save.
  }
}
