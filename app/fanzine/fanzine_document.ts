import InvalidZinePayloadException from '#exceptions/invalid_zine_payload_exception'
import {
  ALLOWED_ASSET_MIME_TYPES,
  MAX_TITLE_LENGTH,
  MAX_ZINE_JSON_BYTES,
  type AllowedAssetMimeType,
} from '#values/zine_limits'
import { ZineDocumentParseError, ZineDocumentParser } from '../../shared/fanzine/document.js'
import { ASSET_MIME_TO_EXT } from '../../shared/fanzine/image_mime.js'
import type { ZineAssetRecord, ZineDocumentV1 } from '../../types/fanzine.js'

const ALLOWED_MIME_SET = new Set<string>(ALLOWED_ASSET_MIME_TYPES)

export default class FanzineDocument {
  static readonly columnCodec = {
    consume: (value: unknown): ZineDocumentV1 =>
      typeof value === 'string' ? (JSON.parse(value) as ZineDocumentV1) : (value as ZineDocumentV1),
    prepare: (value: unknown): string =>
      typeof value === 'string' ? value : JSON.stringify(value),
  }

  private constructor(
    private readonly value: ZineDocumentV1,
    private readonly assetIds: readonly string[],
    private readonly elements: number,
    private readonly filledPages: number
  ) {}

  static parse(input: unknown): FanzineDocument {
    let raw: unknown = input
    const serialized =
      typeof input === 'string'
        ? input
        : input !== null && typeof input === 'object'
          ? JSON.stringify(input)
          : null

    if (serialized !== null && Buffer.byteLength(serialized, 'utf8') > MAX_ZINE_JSON_BYTES) {
      throw new InvalidZinePayloadException('Zine document exceeds maximum size')
    }
    if (typeof input === 'string') {
      try {
        raw = JSON.parse(input)
      } catch {
        throw new InvalidZinePayloadException('Zine document is not valid JSON')
      }
    }

    try {
      const parsed = ZineDocumentParser.parse(raw)
      return new FanzineDocument(
        parsed.document,
        Array.from(parsed.referencedAssetIds).sort(),
        parsed.elementCount,
        parsed.filledPageCount
      )
    } catch (error) {
      if (error instanceof ZineDocumentParseError) {
        throw new InvalidZinePayloadException(error.message)
      }
      throw error
    }
  }

  toValue(): ZineDocumentV1 {
    return this.value
  }

  toJson(): string {
    return JSON.stringify(this.value)
  }

  referencedAssetIds(): readonly string[] {
    return this.assetIds
  }

  // Saved versions can predate today's importer. Grant access only where a placement
  // and its saved asset entry agree, without revalidating unrelated page settings.
  static storedAssetIds(document: ZineDocumentV1) {
    const ids = new Set<string>()
    for (const page of document.pages) {
      for (const element of page.elements) {
        if (element.type !== 'image' && element.type !== 'rect' && element.type !== 'circle')
          continue
        const image = element.type === 'image' ? element : element.fillImage
        if (!image) continue
        const id = ZineDocumentParser.parseAssetRef(image.src)
        if (id && document.assets?.[id]?.id === id) ids.add(id)
      }
    }
    return [...ids]
  }

  title(): string {
    return this.value.metadata.title
  }

  locale(): string | null {
    return this.value.metadata.locale ?? null
  }

  elementCount(): number {
    return this.elements
  }

  filledPageCount(): number {
    return this.filledPages
  }

  withTitle(nextTitle: string): FanzineDocument {
    return new FanzineDocument(
      {
        ...this.value,
        metadata: {
          ...this.value.metadata,
          title: nextTitle.trim().slice(0, MAX_TITLE_LENGTH),
          updatedAt: new Date().toISOString(),
        },
      },
      [...this.assetIds],
      this.elements,
      this.filledPages
    )
  }

  withVerifiedAssets(
    ownedAssets: ReadonlyArray<{
      sha256: string
      mimeType: string
      bytes: number
      naturalWidth: number | null
      naturalHeight: number | null
    }>,
    missingImageMessage: string
  ): FanzineDocument {
    const ownedByHash = new Map(ownedAssets.map((asset) => [asset.sha256, asset]))
    const assets: Record<string, ZineAssetRecord> = {}

    for (const sha256 of this.assetIds) {
      const owned = ownedByHash.get(sha256)
      if (!owned || !ALLOWED_MIME_SET.has(owned.mimeType)) {
        throw new InvalidZinePayloadException(missingImageMessage, 'missingImage')
      }
      const mimeType = owned.mimeType as AllowedAssetMimeType
      const fileName = this.value.assets[sha256]?.fileName
      assets[sha256] = {
        id: sha256,
        path: `assets/${sha256}.${ASSET_MIME_TO_EXT[mimeType]}`,
        mimeType,
        bytes: owned.bytes,
        ...(owned.naturalWidth ? { naturalWidth: owned.naturalWidth } : {}),
        ...(owned.naturalHeight ? { naturalHeight: owned.naturalHeight } : {}),
        ...(fileName ? { fileName } : {}),
      }
    }

    return new FanzineDocument(
      { ...this.value, assets },
      [...this.assetIds],
      this.elements,
      this.filledPages
    )
  }
}
