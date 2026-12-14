import type { Data } from '@generated/data'
import type { ZineAssetRecord } from '../../types/fanzine_file.js'
import {
  CloudRequestError,
  type CloudQuotaKind,
  type CloudZinePort,
  type CreateCloudZineInput,
  type PublishCloudZineInput,
  type PublishCloudZineResult,
  type SaveCloudZineResult,
  type UnpublishCloudZineResult,
  type UpdateCloudZineInput,
  type UploadedCloudAsset,
} from '../ports/cloud_zine_port.js'

type FetchLike = typeof fetch

export type HttpCloudZineAdapterOptions = {
  fetch?: FetchLike
  readCookie?: () => string
}

function readXsrfToken(readCookie: () => string): string | null {
  const cookie = readCookie()
  const match = cookie.match(/(?:^|;\s*)XSRF-TOKEN=([^;]+)/)
  return match ? decodeURIComponent(match[1]) : null
}

function buildJsonHeaders(readCookie: () => string): Record<string, string> {
  const headers: Record<string, string> = {
    Accept: 'application/json',
  }
  const token = readXsrfToken(readCookie)
  if (token) {
    headers['X-XSRF-TOKEN'] = token
  }
  return headers
}

async function toCloudRequestError(
  response: Response,
  resource: CloudQuotaKind
): Promise<CloudRequestError> {
  const body = (await response.json().catch(() => null)) as {
    code?: string
    quota?: string
    canUpgrade?: boolean
    message?: string
  } | null
  const quota: CloudQuotaKind | null =
    body?.code === 'E_ZINE_QUOTA_EXCEEDED' ? (body.quota === 'images' ? 'images' : resource) : null
  return new CloudRequestError(quota, body?.canUpgrade === true, body?.message)
}

function buildZineFormData(input: CreateCloudZineInput, expectedVersion?: number): FormData {
  const form = new FormData()
  if (input.uploadSession) form.append('uploadSession', input.uploadSession)
  form.append('title', input.title)
  if (input.locale) form.append('locale', input.locale)
  form.append('document', JSON.stringify(input.document))
  if (expectedVersion !== undefined) {
    form.append('expectedVersion', String(expectedVersion))
  }
  if (input.cover) {
    const ext = input.cover.mimeType === 'image/png' ? 'png' : 'webp'
    form.append(
      'cover',
      new Blob([input.cover.bytes], { type: input.cover.mimeType }),
      `cover.${ext}`
    )
  }
  return form
}

export class HttpCloudZineAdapter implements CloudZinePort {
  readonly #fetch: FetchLike
  readonly #readCookie: () => string

  constructor(options: HttpCloudZineAdapterOptions = {}) {
    this.#fetch = options.fetch ?? ((input, init) => globalThis.fetch(input, init))
    this.#readCookie =
      options.readCookie ?? (() => (typeof document === 'undefined' ? '' : document.cookie))
  }

  async uploadAsset(input: {
    bytes: Uint8Array<ArrayBuffer>
    uploadSession?: string
  }): Promise<UploadedCloudAsset> {
    const form = new FormData()
    form.append('file', new Blob([input.bytes]), 'image.png')
    if (input.uploadSession) form.append('uploadSession', input.uploadSession)

    const response = await this.#fetch('/zine-assets', {
      method: 'POST',
      credentials: 'same-origin',
      headers: buildJsonHeaders(this.#readCookie),
      body: form,
    })

    if (!response.ok) {
      throw await toCloudRequestError(response, 'images')
    }

    const json = (await response.json()) as {
      data: {
        sha256: string
        mimeType: ZineAssetRecord['mimeType']
        bytes: { raw: number }
        naturalWidth: number | null
        naturalHeight: number | null
      }
    }

    return {
      sha256: json.data.sha256,
      mimeType: json.data.mimeType,
      bytes: json.data.bytes.raw,
      ...(json.data.naturalWidth ? { naturalWidth: json.data.naturalWidth } : {}),
      ...(json.data.naturalHeight ? { naturalHeight: json.data.naturalHeight } : {}),
    }
  }

  async createZine(input: CreateCloudZineInput): Promise<Data.Zine.Variants['forSaveResult']> {
    const response = await this.#fetch('/zines', {
      method: 'POST',
      credentials: 'same-origin',
      headers: buildJsonHeaders(this.#readCookie),
      body: buildZineFormData(input),
    })

    if (!response.ok) {
      throw await toCloudRequestError(response, 'drafts')
    }

    const json = (await response.json()) as {
      data: Data.Zine.Variants['forSaveResult']
    }
    return json.data
  }

  async updateZine(input: UpdateCloudZineInput): Promise<SaveCloudZineResult> {
    const response = await this.#fetch(`/zines/${input.zineId}`, {
      method: 'PATCH',
      credentials: 'same-origin',
      headers: buildJsonHeaders(this.#readCookie),
      body: buildZineFormData(input, input.expectedVersion),
    })

    if (response.status === 409) {
      const body = (await response.json().catch(() => null)) as {
        currentVersion?: number
        updatedAt?: string
      } | null
      return {
        kind: 'conflict',
        conflict: {
          currentVersion: body?.currentVersion ?? input.expectedVersion + 1,
          updatedAt: body?.updatedAt ?? new Date().toISOString(),
        },
      }
    }

    if (!response.ok) {
      throw await toCloudRequestError(response, 'drafts')
    }

    const json = (await response.json()) as {
      data: Data.Zine.Variants['forSaveResult']
    }
    return { kind: 'ok', data: json.data }
  }

  async publishZine(input: PublishCloudZineInput): Promise<PublishCloudZineResult> {
    const form = new FormData()
    form.append('title', input.title)
    form.append('description', input.description)
    form.append('authorName', input.authorName)
    form.append('allowDownloadFanzine', input.allowDownloadFanzine ? 'true' : 'false')
    if (input.cover) {
      const ext = input.cover.mimeType === 'image/png' ? 'png' : 'webp'
      form.append(
        'cover',
        new Blob([input.cover.bytes], { type: input.cover.mimeType }),
        `cover.${ext}`
      )
    }
    if (input.ogImage) {
      form.append('ogImage', new Blob([input.ogImage], { type: 'image/png' }), 'og.png')
    }

    const response = await this.#fetch(`/zines/${input.zineId}/publication`, {
      method: 'POST',
      credentials: 'same-origin',
      headers: buildJsonHeaders(this.#readCookie),
      body: form,
    })

    if (!response.ok) {
      const body = (await response.json().catch(() => null)) as { message?: string } | null
      return { ok: false, message: body?.message }
    }

    const json = (await response.json()) as { data: Data.ZinePublication }
    return { ok: true, data: json.data }
  }

  async unpublishZine(zineId: number): Promise<UnpublishCloudZineResult> {
    const response = await this.#fetch(`/zines/${zineId}/publication`, {
      method: 'DELETE',
      credentials: 'same-origin',
      headers: buildJsonHeaders(this.#readCookie),
    })

    if (!response.ok) {
      return { ok: false }
    }

    const json = (await response.json()) as { data: Data.ZinePublication }
    return { ok: true, data: json.data }
  }
}

export const defaultHttpCloudZineAdapter = new HttpCloudZineAdapter()
