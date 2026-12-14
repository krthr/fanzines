import type { HydratedZineDocument } from '../../types/fanzine_file.js'
import type { ZineElement, ZineState } from '../../types/zine.js'
import {
  hydrateZineDocumentToState,
  packFanzineArchive,
  serializeZineStateToDocument,
  unpackFanzineArchive,
} from '../../utils/fanzine_format.js'
import type { CloudImageUpload } from '../ports/cloud_zine_port.js'
import type { MediaPort, RenderOgCardInput, SignedAssetSource } from '../ports/media_port.js'

export class FakeMediaAdapter implements MediaPort {
  readonly liveUrls = new Set<string>()
  readonly revokedUrls = new Set<string>()
  readonly downloads: Array<{ filename: string; bytes: number }> = []
  readonly signedSources: SignedAssetSource[] = []
  coverRenderCount = 0
  ogRenderCount = 0

  readonly #assetBytes = new Map<string, Uint8Array<ArrayBuffer>>()
  #urlCounter = 0
  #packGate: { reached: () => void; promise: Promise<void> } | null = null

  pauseNextPack(): { reached: Promise<void>; release: () => void } {
    let markReached!: () => void
    const reached = new Promise<void>((resolve) => {
      markReached = resolve
    })
    let release!: () => void
    const promise = new Promise<void>((resolve) => {
      release = resolve
    })
    const gate = { reached: markReached, promise }
    this.#packGate = gate
    return {
      reached,
      release: () => {
        if (this.#packGate === gate) this.#packGate = null
        release()
      },
    }
  }

  registerAsset(src: string, bytes: Uint8Array<ArrayBuffer>) {
    this.#assetBytes.set(src, bytes)
  }

  createTrackedBlobUrl(bytes: Uint8Array<ArrayBuffer>, mimeType = 'image/png'): string {
    const url = this.createObjectUrl(new Blob([bytes], { type: mimeType }))
    this.#assetBytes.set(url, bytes)
    return url
  }

  isLive(url: string): boolean {
    return this.liveUrls.has(url)
  }

  isRevoked(url: string): boolean {
    return this.revokedUrls.has(url)
  }

  createObjectUrl(_blob: Blob): string {
    const url = `blob:test-${++this.#urlCounter}`
    this.liveUrls.add(url)
    return url
  }

  revokeObjectUrl(url: string): void {
    this.liveUrls.delete(url)
    this.revokedUrls.add(url)
  }

  async readAssetBytes(src: string): Promise<Uint8Array<ArrayBuffer>> {
    const existing = this.#assetBytes.get(src)
    if (existing) return existing
    const encoded = new TextEncoder().encode(src)
    const copy = new Uint8Array(new ArrayBuffer(encoded.byteLength))
    copy.set(encoded)
    return copy
  }

  async renderCoverPreview(_state: ZineState): Promise<CloudImageUpload | null> {
    this.coverRenderCount += 1
    return { bytes: new Uint8Array(new ArrayBuffer(8)), mimeType: 'image/webp' }
  }

  async renderOgCard(
    _state: ZineState,
    _options: RenderOgCardInput
  ): Promise<Uint8Array<ArrayBuffer> | null> {
    this.ogRenderCount += 1
    return new Uint8Array(new ArrayBuffer(12))
  }

  async packFanzine(
    state: ZineState,
    options?: { locale?: string }
  ): Promise<{ bytes: Uint8Array<ArrayBuffer> }> {
    if (this.#packGate) {
      const gate = this.#packGate
      this.#packGate = null
      gate.reached()
      await gate.promise
    }
    const pkg = await serializeZineStateToDocument(
      state,
      (src) => this.readAssetBytes(src),
      options
    )
    const raw = await packFanzineArchive(pkg)
    const copy = new Uint8Array(new ArrayBuffer(raw.byteLength))
    copy.set(raw)
    return { bytes: copy }
  }

  async unpackAndHydrateFanzine(bytes: Uint8Array<ArrayBuffer>): Promise<HydratedZineDocument> {
    const unpacked = await unpackFanzineArchive(bytes)
    const assetUrls = new Map<string, string>()
    for (const [assetId, asset] of unpacked.assets.entries()) {
      const copy = new Uint8Array(new ArrayBuffer(asset.bytes.byteLength))
      copy.set(asset.bytes)
      assetUrls.set(assetId, this.createTrackedBlobUrl(copy, asset.mimeType))
    }
    return hydrateZineDocumentToState(unpacked.document, (assetId) => {
      const record = unpacked.document.assets[assetId]
      return {
        src: assetUrls.get(assetId) ?? '',
        naturalWidth: record?.naturalWidth,
        naturalHeight: record?.naturalHeight,
      }
    })
  }

  downloadBlob(blob: Blob, filename: string): void {
    this.downloads.push({ filename, bytes: blob.size })
  }

  async ensureFontsLoaded(_elements: readonly ZineElement[]): Promise<void> {}

  setSignedImageUrls(source: SignedAssetSource): void {
    this.signedSources.push(source)
  }
}
