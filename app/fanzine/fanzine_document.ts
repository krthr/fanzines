import InvalidZinePayloadException from '#exceptions/invalid_zine_payload_exception'
import {
  ALLOWED_ASSET_MIME_TYPES,
  MAX_TITLE_LENGTH,
  MAX_ZINE_ELEMENT_COUNT,
  MAX_ZINE_JSON_BYTES,
  type AllowedAssetMimeType,
} from '#values/zine_limits'
import {
  ZineDocumentParseError,
  parseZineDocumentV1,
} from '../../shared/fanzine/document.js'
import { ASSET_MIME_TO_EXT } from '../../shared/fanzine/image_mime.js'
import type { ZineAssetRecord, ZineDocumentV1 } from '../../types/fanzine.js'

const ALLOWED_MIME_SET = new Set<string>(ALLOWED_ASSET_MIME_TYPES)

export default class FanzineDocument {
  readonly #value: ZineDocumentV1
  readonly #referencedAssetIds: readonly string[]
  readonly #elementCount: number
  readonly #filledPageCount: number

  private constructor(
    value: ZineDocumentV1,
    referencedAssetIds: string[],
    elementCount: number,
    filledPageCount: number
  ) {
    this.#value = value
    this.#referencedAssetIds = referencedAssetIds
    this.#elementCount = elementCount
    this.#filledPageCount = filledPageCount
  }

  static parse(input: unknown): FanzineDocument {
    let raw: unknown = input
    if (typeof input === 'string') {
      if (Buffer.byteLength(input, 'utf8') > MAX_ZINE_JSON_BYTES) {
        throw new InvalidZinePayloadException('Zine document exceeds maximum size')
      }
      try {
        raw = JSON.parse(input)
      } catch {
        throw new InvalidZinePayloadException('Zine document is not valid JSON')
      }
    } else if (input !== null && typeof input === 'object') {
      const encoded = JSON.stringify(input)
      if (Buffer.byteLength(encoded, 'utf8') > MAX_ZINE_JSON_BYTES) {
        throw new InvalidZinePayloadException('Zine document exceeds maximum size')
      }
    }

    try {
      const parsed = parseZineDocumentV1(raw, {
        maxElementCount: MAX_ZINE_ELEMENT_COUNT,
      })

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
    return this.#value
  }

  toJson(): string {
    return JSON.stringify(this.#value)
  }

  referencedAssetIds(): readonly string[] {
    return this.#referencedAssetIds
  }

  title(): string {
    return this.#value.metadata.title
  }

  locale(): string | null {
    return this.#value.metadata.locale ?? null
  }

  elementCount(): number {
    return this.#elementCount
  }

  filledPageCount(): number {
    return this.#filledPageCount
  }

  withTitle(nextTitle: string): FanzineDocument {
    const cleaned = nextTitle.trim().slice(0, MAX_TITLE_LENGTH)
    const updated: ZineDocumentV1 = {
      ...this.#value,
      metadata: {
        ...this.#value.metadata,
        title: cleaned,
        updatedAt: new Date().toISOString(),
      },
    }

    return new FanzineDocument(
      updated,
      [...this.#referencedAssetIds],
      this.#elementCount,
      this.#filledPageCount
    )
  }

  withVerifiedAssets(
    ownedAssets: ReadonlyArray<{
      sha256: string
      mimeType: string
      bytes: number
      naturalWidth: number | null
      naturalHeight: number | null
    }>
  ): FanzineDocument {
    const ownedByHash = new Map(ownedAssets.map((asset) => [asset.sha256, asset]))
    const records: Record<string, ZineAssetRecord> = {}

    for (const sha256 of this.#referencedAssetIds) {
      const owned = ownedByHash.get(sha256)
      if (!owned || !ALLOWED_MIME_SET.has(owned.mimeType)) {
        throw new InvalidZinePayloadException('One or more referenced image assets do not exist')
      }
      const mimeType = owned.mimeType as AllowedAssetMimeType
      const existingFileName = this.#value.assets[sha256]?.fileName
      records[sha256] = {
        id: sha256,
        path: `assets/${sha256}.${ASSET_MIME_TO_EXT[mimeType]}`,
        mimeType,
        bytes: owned.bytes,
        ...(owned.naturalWidth ? { naturalWidth: owned.naturalWidth } : {}),
        ...(owned.naturalHeight ? { naturalHeight: owned.naturalHeight } : {}),
        ...(existingFileName ? { fileName: existingFileName } : {}),
      }
    }

    const updated: ZineDocumentV1 = {
      ...this.#value,
      assets: records,
    }

    return new FanzineDocument(
      updated,
      [...this.#referencedAssetIds],
      this.#elementCount,
      this.#filledPageCount
    )
  }
}
