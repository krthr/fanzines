import { isFillableShapeElement, type ZineSnapshot } from '../../types/zine.js'
import { cloneZineSnapshot } from '../internal/snapshot_helpers.js'
import {
  LocalDraftConflict,
  type DraftImages,
  type DraftStoragePort,
  type LocalDraftRecord,
  type PendingCloudDraft,
  type PendingDraftIntent,
  type StoredDraftImage,
} from '../ports/draft_storage_port.js'

type StoredSlot = {
  snapshot?: ZineSnapshot
  images?: StoredDraftImage[]
  revision: number
}

const HANDOFF_TTL_MS = 2 * 60 * 60 * 1000

function imageSources(snapshot: ZineSnapshot) {
  return Object.values(snapshot.elements).flatMap((element) => {
    if (element.type === 'image') return [element]
    if (isFillableShapeElement(element) && element.fillImage) return [element.fillImage]
    return []
  })
}

export class InMemoryDraftStorageAdapter implements DraftStoragePort {
  readonly #slots = new Map<string, StoredSlot>()
  readonly #handoffs = new Map<string, PendingCloudDraft>()
  #activeOwner = 'guest'
  #tabHandoffKey: string | null = null
  #failNextRead = false
  #blobCounter = 0
  #now: () => number
  #readImageBytes: (src: string) => Promise<{ bytes: ArrayBuffer; type: string }>
  #createBlobUrl: (blob: Blob) => string

  constructor(
    options: {
      now?: () => number
      readImageBytes?: (src: string) => Promise<{ bytes: ArrayBuffer; type: string }>
      createBlobUrl?: (blob: Blob) => string
    } = {}
  ) {
    this.#now = options.now ?? (() => Date.now())
    this.#readImageBytes =
      options.readImageBytes ??
      (async (src) => ({
        bytes: new TextEncoder().encode(src).buffer as ArrayBuffer,
        type: 'image/png',
      }))
    this.#createBlobUrl = options.createBlobUrl ?? (() => `blob:restored-${++this.#blobCounter}`)
  }

  setActiveOwner(owner: string) {
    this.#activeOwner = owner
  }

  failNextRead() {
    this.#failNextRead = true
  }

  bumpRevision(owner: string) {
    const slot = this.#slots.get(owner) ?? { revision: 0 }
    slot.revision += 1
    this.#slots.set(owner, slot)
  }

  seedLocal(owner: string, snapshot: ZineSnapshot, images: StoredDraftImage[] = [], revision = 1) {
    this.#slots.set(owner, {
      snapshot: cloneZineSnapshot(snapshot),
      images: [...images],
      revision,
    })
  }

  seedLegacyHandoff(bytes: Uint8Array<ArrayBuffer>, intent: PendingDraftIntent = 'save') {
    this.#tabHandoffKey = null
    this.#handoffs.set('pending', {
      bytes,
      intent,
      savedAt: this.#now(),
    })
  }

  peekLocal(owner: string): StoredSlot | undefined {
    return this.#slots.get(owner)
  }

  peekHandoff(): PendingCloudDraft | null {
    const key = this.#tabHandoffKey ?? 'pending'
    return this.#handoffs.get(key) ?? null
  }

  canAccess(owner: string): boolean {
    if (owner === 'guest') return true
    return this.#activeOwner === owner
  }

  async hasLocal(owner: string): Promise<boolean> {
    if (!this.canAccess(owner)) return false
    return this.#slots.get(owner)?.snapshot !== undefined
  }

  async readLocal(owner: string): Promise<LocalDraftRecord> {
    if (this.#failNextRead) {
      this.#failNextRead = false
      throw new Error('Simulated IDB read failure')
    }
    if (!this.canAccess(owner)) throw new Error('Draft account changed')
    const slot = this.#slots.get(owner)
    return {
      snapshot: slot?.snapshot ? cloneZineSnapshot(slot.snapshot) : undefined,
      images: slot?.images ? [...slot.images] : undefined,
      revision: slot?.revision ?? 0,
    }
  }

  async writeLocal(
    owner: string,
    expectedRevision: number,
    snapshot?: ZineSnapshot,
    images?: DraftImages
  ): Promise<number> {
    const current = this.#slots.get(owner) ?? { revision: 0 }
    if (!this.canAccess(owner) || current.revision !== expectedRevision) {
      throw new LocalDraftConflict()
    }

    const nextRevision = expectedRevision + 1
    if (!snapshot) {
      this.#slots.set(owner, { revision: nextRevision })
      return nextRevision
    }

    const nextImages = images
      ? images.size > 0
        ? [...images.values()]
        : undefined
      : current.images
    this.#slots.set(owner, {
      snapshot: cloneZineSnapshot(snapshot),
      images: nextImages,
      revision: nextRevision,
    })
    return nextRevision
  }

  async collectImages(snapshot: ZineSnapshot, previous: DraftImages): Promise<DraftImages> {
    const images: DraftImages = new Map()
    for (const image of imageSources(snapshot)) {
      const src = image.src
      let asset = previous.get(src) ?? images.get(src)
      if (!asset) {
        const loaded = await this.#readImageBytes(src)
        asset = { key: src, bytes: loaded.bytes, type: loaded.type }
      }
      images.set(src, asset)
      image.src = asset.key
    }
    if (images.size === previous.size && [...images.keys()].every((src) => previous.has(src))) {
      return previous
    }
    return images
  }

  restoreImages(snapshot: ZineSnapshot, images: StoredDraftImage[] = []): DraftImages {
    const stored = new Map(images.map((image) => [image.key, image]))
    const sources = imageSources(snapshot)
    for (const image of sources) {
      if (!(stored.get(image.src)?.bytes instanceof ArrayBuffer)) {
        throw new Error('Missing local image')
      }
    }

    const live: DraftImages = new Map()
    const urls = new Map<string, string>()
    for (const image of sources) {
      const asset = stored.get(image.src)!
      let url = urls.get(asset.key)
      if (!url) {
        url = this.#createBlobUrl(new Blob([asset.bytes], { type: asset.type }))
        urls.set(asset.key, url)
        live.set(url, asset)
      }
      image.src = url
    }
    return live
  }

  async saveHandoff(
    bytes: Uint8Array<ArrayBuffer>,
    intent: PendingDraftIntent,
    guestRevision?: number
  ): Promise<void> {
    const key = `handoff-${++this.#blobCounter}`
    if (this.#tabHandoffKey) this.#handoffs.delete(this.#tabHandoffKey)
    this.#tabHandoffKey = key
    this.#handoffs.set(key, {
      bytes,
      intent,
      savedAt: this.#now(),
      guestRevision,
    })
  }

  async loadHandoff(): Promise<PendingCloudDraft | null> {
    const key = this.#tabHandoffKey ?? 'pending'
    const entry = this.#handoffs.get(key)
    if (!entry) return null
    if (this.#now() - entry.savedAt > HANDOFF_TTL_MS) {
      this.#handoffs.delete(key)
      if (key === this.#tabHandoffKey) this.#tabHandoffKey = null
      return null
    }
    return { ...entry, legacy: key === 'pending' }
  }

  async clearHandoff(legacy = false): Promise<void> {
    const key = legacy ? 'pending' : this.#tabHandoffKey
    if (!key) return
    if (!legacy) this.#tabHandoffKey = null
    this.#handoffs.delete(key)
  }
}
