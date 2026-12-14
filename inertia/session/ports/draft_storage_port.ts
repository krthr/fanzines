import type { ZineSnapshot } from '../../types/zine.js'

export type PendingDraftIntent = 'save' | 'publish' | 'remix' | 'owner_remix'

export type PendingCloudDraft = {
  bytes: Uint8Array<ArrayBuffer>
  intent: PendingDraftIntent
  savedAt: number
  guestRevision?: number
  legacy?: boolean
}

export type StoredDraftImage = {
  key: string
  bytes: ArrayBuffer
  type: string
}

export type DraftImages = Map<string, StoredDraftImage>

export type LocalDraftRecord = {
  snapshot: ZineSnapshot | undefined
  images: StoredDraftImage[] | undefined
  revision: number
}

export class LocalDraftConflict extends Error {
  constructor(message = 'Local draft conflict') {
    super(message)
    this.name = 'LocalDraftConflict'
  }
}

export function draftOwner(userId?: number): string {
  return userId === undefined ? 'guest' : `user:${userId}`
}

export interface DraftStoragePort {
  canAccess(owner: string): boolean
  hasLocal(owner: string): Promise<boolean>
  readLocal(owner: string): Promise<LocalDraftRecord>
  writeLocal(
    owner: string,
    expectedRevision: number,
    snapshot?: ZineSnapshot,
    images?: DraftImages
  ): Promise<number>
  collectImages(snapshot: ZineSnapshot, previous: DraftImages): Promise<DraftImages>
  restoreImages(snapshot: ZineSnapshot, images?: StoredDraftImage[]): DraftImages
  saveHandoff(
    bytes: Uint8Array<ArrayBuffer>,
    intent: PendingDraftIntent,
    guestRevision?: number
  ): Promise<void>
  loadHandoff(): Promise<PendingCloudDraft | null>
  clearHandoff(legacy?: boolean): Promise<void>
}
