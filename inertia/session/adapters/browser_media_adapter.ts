import type { HydratedZineDocument } from '../../types/fanzine_file.js'
import type { ZineElement, ZineState } from '../../types/zine.js'
import { triggerBlobDownload } from '../../utils/download.js'
import {
  hydrateUnpackedFanzineInBrowser,
  packZineStateToBytes,
  renderCoverPreview,
  resolveBrowserAssetBytes,
} from '../../utils/fanzine_browser.js'
import { unpackFanzineArchive } from '../../utils/fanzine_format.js'
import { renderOgCardPng } from '../../utils/render_og_card.js'
import { ensureZineFontsLoaded } from '../../utils/zine_fonts.js'
import { setSignedImageUrls } from '../../utils/zine_image_cache.js'
import type { CloudImageUpload } from '../ports/cloud_zine_port.js'
import type { MediaPort, RenderOgCardInput, SignedAssetSource } from '../ports/media_port.js'

export class BrowserMediaAdapter implements MediaPort {
  createObjectUrl(blob: Blob): string {
    return URL.createObjectURL(blob)
  }

  revokeObjectUrl(url: string): void {
    if (typeof window === 'undefined' || !url.startsWith('blob:')) return
    URL.revokeObjectURL(url)
  }

  readAssetBytes(src: string): Promise<Uint8Array<ArrayBuffer>> {
    return resolveBrowserAssetBytes(src)
  }

  async renderCoverPreview(state: ZineState): Promise<CloudImageUpload | null> {
    const preview = await renderCoverPreview(state)
    if (!preview) return null
    return { bytes: preview.bytes, mimeType: preview.mimeType }
  }

  renderOgCard(
    state: ZineState,
    options: RenderOgCardInput
  ): Promise<Uint8Array<ArrayBuffer> | null> {
    return renderOgCardPng(state, options)
  }

  async packFanzine(
    state: ZineState,
    options?: { locale?: string }
  ): Promise<{ bytes: Uint8Array<ArrayBuffer> }> {
    const packed = await packZineStateToBytes(state, options)
    return { bytes: packed.bytes }
  }

  async unpackAndHydrateFanzine(bytes: Uint8Array<ArrayBuffer>): Promise<HydratedZineDocument> {
    const unpacked = await unpackFanzineArchive(bytes)
    return hydrateUnpackedFanzineInBrowser(unpacked)
  }

  downloadBlob(blob: Blob, filename: string): void {
    triggerBlobDownload(blob, filename)
  }

  async ensureFontsLoaded(elements: readonly ZineElement[]): Promise<void> {
    await ensureZineFontsLoaded([...elements])
  }

  setSignedImageUrls(source: SignedAssetSource): void {
    setSignedImageUrls({
      assetUrls: source.assetUrls ?? {},
      signedAssetUrls: source.signedAssetUrls ?? {},
    })
  }
}

export const defaultBrowserMediaAdapter = new BrowserMediaAdapter()
