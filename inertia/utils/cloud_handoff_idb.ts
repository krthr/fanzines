import { draftTransaction } from '~/utils/draft_transaction'

const DB_NAME = 'fanzines-cloud-handoff'
const HANDOFF_TTL_MS = 2 * 60 * 60 * 1000

export type PendingDraftIntent = 'save' | 'publish' | 'remix' | 'owner_remix'
export type PendingCloudDraftStatus = 'pending' | 'signing-in' | 'uploading' | 'failed'
export type PendingCloudDraftFailure = {
  quota: 'images' | 'drafts' | null
  canUpgrade: boolean
  asCopy: boolean
  accountChanged?: boolean
}

export type PendingCloudDraft = {
  key?: string
  bytes: Uint8Array<ArrayBuffer>
  intent: PendingDraftIntent
  savedAt: number
  userId?: number
  status?: PendingCloudDraftStatus
  failedSave?: PendingCloudDraftFailure
  legacy?: boolean
}

function expired(record: PendingCloudDraft) {
  return !Number.isFinite(record.savedAt) || Date.now() - record.savedAt >= HANDOFF_TTL_MS
}

export async function savePendingCloudDraft(
  bytes: Uint8Array<ArrayBuffer>,
  intent: PendingDraftIntent
): Promise<string> {
  // Only the tab that initiated this redirect should consume its handoff.
  // flow-allow cryptography.md: the browser needs a random tab key before it can contact the server.
  const key = crypto.randomUUID()
  const previous = sessionStorage.getItem(DB_NAME)
  const savedAt = Date.now()
  await draftTransaction(DB_NAME, 'readwrite', (store) => {
    const cursor = store.openCursor()
    cursor.onsuccess = () => {
      const row = cursor.result
      if (!row) return
      if (expired(row.value)) row.delete()
      row.continue()
    }
    store.add({ bytes, intent, savedAt, status: 'signing-in' }, key)
    return () => undefined
  })
  try {
    sessionStorage.setItem(DB_NAME, key)
  } catch (error) {
    await deleteSnapshot(key)
    throw error
  }
  if (previous) void deleteSnapshot(previous).catch(() => {})
  return key
}

export async function loadPendingCloudDraft(
  expectedKey?: string
): Promise<PendingCloudDraft | 'expired' | null> {
  const key = sessionStorage.getItem(DB_NAME) ?? 'pending'
  if (expectedKey && expectedKey !== key) return null
  return draftTransaction(DB_NAME, 'readwrite', (store) => {
    let pending: PendingCloudDraft | 'expired' | null = null
    const request = store.get(key)
    request.onsuccess = () => {
      const value = request.result as PendingCloudDraft | undefined
      if (!value || !(value.bytes instanceof Uint8Array) || expired(value)) {
        if (value) store.delete(key)
        if (key !== 'pending' && sessionStorage.getItem(DB_NAME) === key) {
          sessionStorage.removeItem(DB_NAME)
          pending = 'expired'
        }
        return
      }
      const isLegacy = key === 'pending'
      pending = { ...value, key: isLegacy ? undefined : key, legacy: isLegacy }
    }
    return () => pending
  })
}

export async function updatePendingCloudDraft(
  key: string,
  patch: Pick<PendingCloudDraft, 'userId' | 'status' | 'failedSave'>
): Promise<void> {
  try {
    if (sessionStorage.getItem(DB_NAME) !== key) return
    await draftTransaction(DB_NAME, 'readwrite', (store) => {
      const request = store.get(key)
      request.onsuccess = () => {
        const value = request.result as PendingCloudDraft | undefined
        if (!value || (value.userId !== undefined && value.userId !== patch.userId)) return
        if (expired(value)) {
          store.delete(key)
          if (sessionStorage.getItem(DB_NAME) === key) sessionStorage.removeItem(DB_NAME)
          return
        }
        store.put({ ...value, ...patch }, key)
      }
      return () => undefined
    })
  } catch {
    // Storage can be disabled. Never block an active cloud save or failure recovery.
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
    const key = legacy ? 'pending' : sessionStorage.getItem(DB_NAME)
    if (!key) return
    if (!legacy && expectedKey && key !== expectedKey) return
    if (!legacy) sessionStorage.removeItem(DB_NAME)
    await deleteSnapshot(key)
  } catch {
    // Storage can be disabled. Never block logout or a completed cloud save.
  }
}
