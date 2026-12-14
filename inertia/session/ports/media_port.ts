import type { HydratedZineDocument } from '../../types/fanzine_file.js'
import type { ZineElement, ZineState } from '../../types/zine.js'
import type { CloudImageUpload } from './cloud_zine_port.js'

export type SignedAssetSource = {
  assetUrls?: Record<string, string>
  signedAssetUrls?: Record<string, string>
}

export type RenderOgCardInput = {
  title: string
  authorName: string | null
  badgeText: string
}

export interface MediaPort {
  createObjectUrl(blob: Blob): string
  revokeObjectUrl(url: string): void
  readAssetBytes(src: string): Promise<Uint8Array<ArrayBuffer>>
  renderCoverPreview(state: ZineState): Promise<CloudImageUpload | null>
  renderOgCard(
    state: ZineState,
    options: RenderOgCardInput
  ): Promise<Uint8Array<ArrayBuffer> | null>
  packFanzine(
    state: ZineState,
    options?: { locale?: string }
  ): Promise<{ bytes: Uint8Array<ArrayBuffer> }>
  unpackAndHydrateFanzine(bytes: Uint8Array<ArrayBuffer>): Promise<HydratedZineDocument>
  downloadBlob(blob: Blob, filename: string): void
  ensureFontsLoaded(elements: readonly ZineElement[]): Promise<void>
  setSignedImageUrls(source: SignedAssetSource): void
}
