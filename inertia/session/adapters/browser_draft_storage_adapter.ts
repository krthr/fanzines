import { canAccessDraft } from '../../utils/draft_session.js'
import {
  clearPendingCloudDraft,
  loadPendingCloudDraft,
  savePendingCloudDraft,
} from '../../utils/cloud_handoff_idb.js'
import {
  LocalDraftConflict as LegacyLocalDraftConflict,
  collectImages,
  hasLocalDraft,
  readLocalDraft,
  restoreImages,
  writeLocalDraft,
} from '../../utils/local_draft_idb.js'
import {
  LocalDraftConflict,
  type DraftImages,
  type DraftStoragePort,
  type LocalDraftRecord,
  type PendingCloudDraft,
  type PendingDraftIntent,
  type StoredDraftImage,
} from '../ports/draft_storage_port.js'
import type { ZineSnapshot } from '../../types/zine.js'

export class BrowserDraftStorageAdapter implements DraftStoragePort {
  canAccess(owner: string): boolean {
    return canAccessDraft(owner)
  }

  hasLocal(owner: string): Promise<boolean> {
    return hasLocalDraft(owner)
  }

  readLocal(owner: string): Promise<LocalDraftRecord> {
    return readLocalDraft(owner)
  }

  async writeLocal(
    owner: string,
    expectedRevision: number,
    snapshot?: ZineSnapshot,
    images?: DraftImages
  ): Promise<number> {
    try {
      return await writeLocalDraft(owner, expectedRevision, snapshot, images)
    } catch (error) {
      if (error instanceof LegacyLocalDraftConflict) {
        throw new LocalDraftConflict()
      }
      throw error
    }
  }

  collectImages(snapshot: ZineSnapshot, previous: DraftImages): Promise<DraftImages> {
    return collectImages(snapshot, previous)
  }

  restoreImages(snapshot: ZineSnapshot, images?: StoredDraftImage[]): DraftImages {
    return restoreImages(snapshot, images)
  }

  saveHandoff(
    bytes: Uint8Array<ArrayBuffer>,
    intent: PendingDraftIntent,
    guestRevision?: number
  ): Promise<void> {
    return savePendingCloudDraft(bytes, intent, guestRevision)
  }

  loadHandoff(): Promise<PendingCloudDraft | null> {
    return loadPendingCloudDraft()
  }

  clearHandoff(legacy = false): Promise<void> {
    return clearPendingCloudDraft(legacy)
  }
}

export const defaultBrowserDraftStorageAdapter = new BrowserDraftStorageAdapter()
