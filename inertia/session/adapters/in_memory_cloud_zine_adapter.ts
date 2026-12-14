import type { Data } from '@generated/data'
import type { ZineDocumentV1 } from '../../types/fanzine_file.js'
import { sha256Hex } from '../../utils/sha256.js'
import {
  CloudRequestError,
  type CloudImageUpload,
  type CloudZinePort,
  type CreateCloudZineInput,
  type PublishCloudZineInput,
  type PublishCloudZineResult,
  type SaveCloudZineResult,
  type UnpublishCloudZineResult,
  type UpdateCloudZineInput,
  type UploadedCloudAsset,
} from '../ports/cloud_zine_port.js'

type StoredZine = {
  id: number
  title: string
  version: number
  document: ZineDocumentV1
  cover: CloudImageUpload | null
  updatedAt: string
  publication: Data.ZinePublication | null
}

type Gate = {
  promise: Promise<void>
  markReached: () => void
  resolve: () => void
}

export type PauseGateHandle = {
  readonly reached: Promise<void>
  release(): void
}

export type InMemoryCloudZineOptions = {
  maxZines?: number
  maxAssetBytes?: number
  canUpgrade?: boolean
  now?: () => string
}

export class InMemoryCloudZineAdapter implements CloudZinePort {
  readonly assets = new Map<string, UploadedCloudAsset>()
  readonly zines = new Map<number, StoredZine>()
  uploadCount = 0
  createCount = 0
  updateCount = 0
  coverUploadCount = 0
  lastUploadSession: string | undefined

  #nextZineId = 1
  #nextPublicationId = 1
  #maxZines: number
  #maxAssetBytes: number
  #canUpgrade: boolean
  #now: () => string
  #pendingSaveGate: Gate | null = null
  #pendingPublishGate: Gate | null = null
  #pendingUnpublishGate: Gate | null = null
  #failNextSaveWith: Error | null = null

  constructor(options: InMemoryCloudZineOptions = {}) {
    this.#maxZines = options.maxZines ?? 100
    this.#maxAssetBytes = options.maxAssetBytes ?? 50 * 1024 * 1024
    this.#canUpgrade = options.canUpgrade ?? true
    this.#now = options.now ?? (() => '2026-12-14T20:00:00.000Z')
  }

  #createGate(get: () => Gate | null, assign: (gate: Gate | null) => void): PauseGateHandle {
    let markReached!: () => void
    const reached = new Promise<void>((resolve) => {
      markReached = resolve
    })
    let resolveGate!: () => void
    const promise = new Promise<void>((resolve) => {
      resolveGate = resolve
    })
    const gate: Gate = { promise, markReached, resolve: resolveGate }
    assign(gate)
    return {
      reached,
      release() {
        if (get() === gate) assign(null)
        gate.resolve()
      },
    }
  }

  pauseNextSave(): PauseGateHandle {
    return this.#createGate(
      () => this.#pendingSaveGate,
      (gate) => {
        this.#pendingSaveGate = gate
      }
    )
  }

  pauseNextPublish(): PauseGateHandle {
    return this.#createGate(
      () => this.#pendingPublishGate,
      (gate) => {
        this.#pendingPublishGate = gate
      }
    )
  }

  pauseNextUnpublish(): PauseGateHandle {
    return this.#createGate(
      () => this.#pendingUnpublishGate,
      (gate) => {
        this.#pendingUnpublishGate = gate
      }
    )
  }

  failNextSave(error: Error) {
    this.#failNextSaveWith = error
  }

  bumpServerVersion(zineId: number, updatedAt = this.#now()) {
    const existing = this.zines.get(zineId)
    if (!existing) throw new Error(`Unknown zine ${zineId}`)
    existing.version += 1
    existing.updatedAt = updatedAt
  }

  setLimits(limits: { maxZines?: number; maxAssetBytes?: number; canUpgrade?: boolean }) {
    if (limits.maxZines !== undefined) this.#maxZines = limits.maxZines
    if (limits.maxAssetBytes !== undefined) this.#maxAssetBytes = limits.maxAssetBytes
    if (limits.canUpgrade !== undefined) this.#canUpgrade = limits.canUpgrade
  }

  seedZine(input: {
    id?: number
    title: string
    version?: number
    document: ZineDocumentV1
    publication?: Data.ZinePublication | null
  }) {
    const id = input.id ?? this.#nextZineId++
    if (id >= this.#nextZineId) this.#nextZineId = id + 1
    const stored: StoredZine = {
      id,
      title: input.title,
      version: input.version ?? 1,
      document: structuredClone(input.document),
      cover: null,
      updatedAt: this.#now(),
      publication: input.publication ?? null,
    }
    this.zines.set(id, stored)
    return stored
  }

  async #waitOnGate(get: () => Gate | null, clear: () => void) {
    const gate = get()
    if (!gate) return
    clear()
    gate.markReached()
    await gate.promise
  }

  async #waitIfPaused() {
    await this.#waitOnGate(
      () => this.#pendingSaveGate,
      () => {
        this.#pendingSaveGate = null
      }
    )
  }

  #consumeForcedFailure() {
    if (!this.#failNextSaveWith) return
    const error = this.#failNextSaveWith
    this.#failNextSaveWith = null
    throw error
  }

  #totalAssetBytes(): number {
    let total = 0
    for (const asset of this.assets.values()) total += asset.bytes
    return total
  }

  #toSaveResult(zine: StoredZine): Data.Zine.Variants['forSaveResult'] {
    const elementCount = zine.document.pages.reduce((sum, page) => sum + page.elements.length, 0)
    const filledPageCount = zine.document.pages.filter((page) => page.elements.length > 0).length
    return {
      id: zine.id,
      title: zine.title,
      version: zine.version,
      elementCount,
      filledPageCount,
      coverUrl: zine.cover ? `/zines/${zine.id}/cover?v=${zine.version}` : null,
      hasUnpublishedChanges: Boolean(
        zine.publication?.isPubliclyReadable && zine.version > zine.publication.publishedVersion
      ),
      updatedAt: { raw: zine.updatedAt, formatted: zine.updatedAt },
    }
  }

  async uploadAsset(input: {
    bytes: Uint8Array<ArrayBuffer>
    uploadSession?: string
  }): Promise<UploadedCloudAsset> {
    this.uploadCount += 1
    this.lastUploadSession = input.uploadSession
    const sha256 = await sha256Hex(input.bytes)
    const existing = this.assets.get(sha256)
    if (existing) return existing

    if (this.#totalAssetBytes() + input.bytes.byteLength > this.#maxAssetBytes) {
      throw new CloudRequestError('images', this.#canUpgrade, 'Image storage quota exceeded')
    }

    const uploaded: UploadedCloudAsset = {
      sha256,
      mimeType: 'image/png',
      bytes: input.bytes.byteLength,
      naturalWidth: 800,
      naturalHeight: 1000,
    }
    this.assets.set(sha256, uploaded)
    return uploaded
  }

  async createZine(input: CreateCloudZineInput): Promise<Data.Zine.Variants['forSaveResult']> {
    await this.#waitIfPaused()
    this.#consumeForcedFailure()
    if (this.zines.size >= this.#maxZines) {
      throw new CloudRequestError('drafts', this.#canUpgrade, 'Draft quota exceeded')
    }

    this.createCount += 1
    this.lastUploadSession = input.uploadSession
    if (input.cover) this.coverUploadCount += 1
    const id = this.#nextZineId++
    const stored: StoredZine = {
      id,
      title: input.title,
      version: 1,
      document: structuredClone(input.document),
      cover: input.cover ?? null,
      updatedAt: this.#now(),
      publication: null,
    }
    this.zines.set(id, stored)
    return this.#toSaveResult(stored)
  }

  async updateZine(input: UpdateCloudZineInput): Promise<SaveCloudZineResult> {
    await this.#waitIfPaused()
    this.#consumeForcedFailure()

    const existing = this.zines.get(input.zineId)
    if (!existing) {
      throw new CloudRequestError(null, false, 'Zine not found')
    }
    if (existing.version !== input.expectedVersion) {
      return {
        kind: 'conflict',
        conflict: {
          currentVersion: existing.version,
          updatedAt: existing.updatedAt,
        },
      }
    }

    this.updateCount += 1
    if (input.cover) this.coverUploadCount += 1
    existing.title = input.title
    existing.version += 1
    existing.document = structuredClone(input.document)
    if (input.cover) existing.cover = input.cover
    existing.updatedAt = this.#now()
    return { kind: 'ok', data: this.#toSaveResult(existing) }
  }

  async publishZine(input: PublishCloudZineInput): Promise<PublishCloudZineResult> {
    await this.#waitOnGate(
      () => this.#pendingPublishGate,
      () => {
        this.#pendingPublishGate = null
      }
    )
    const existing = this.zines.get(input.zineId)
    if (!existing) return { ok: false, message: 'Zine not found' }
    if (existing.publication?.isTakenDown) {
      return { ok: false, message: 'Zine has been taken down' }
    }

    const publicId = existing.publication?.publicId ?? `pub-${this.#nextPublicationId++}`
    const publishedAt = this.#now()
    const publication: Data.ZinePublication = {
      id: existing.publication?.id ?? existing.id,
      zineId: existing.id,
      publicId,
      status: 1,
      visibility: 1,
      publishedVersion: existing.version,
      title: input.title,
      description: input.description || null,
      authorName: input.authorName || null,
      locale: existing.document.metadata.locale ?? null,
      allowDownloadFanzine: input.allowDownloadFanzine,
      moderationReason: null,
      statusSlug: 'active',
      visibilitySlug: 'unlisted',
      isPubliclyReadable: true,
      isTakenDown: false,
      isIndexable: false,
      sharePath: `/z/${publicId}`,
      shareUrl: `https://fanzines.test/z/${publicId}`,
      coverUrl: input.cover ? `/z/${publicId}/cover?v=${existing.version}` : null,
      ogImageUrl: input.ogImage ? `https://fanzines.test/z/${publicId}/og.png` : null,
      publishedAt: { raw: publishedAt, formatted: publishedAt },
    }
    existing.publication = publication
    return { ok: true, data: publication }
  }

  async unpublishZine(zineId: number): Promise<UnpublishCloudZineResult> {
    await this.#waitOnGate(
      () => this.#pendingUnpublishGate,
      () => {
        this.#pendingUnpublishGate = null
      }
    )
    const existing = this.zines.get(zineId)
    if (!existing?.publication) return { ok: false }

    const updated: Data.ZinePublication = {
      ...existing.publication,
      status: 2,
      statusSlug: 'unpublished',
      isPubliclyReadable: false,
    }
    existing.publication = updated
    return { ok: true, data: updated }
  }
}
