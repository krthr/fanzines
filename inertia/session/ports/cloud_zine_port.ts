import type { Data } from '@generated/data'
import type { ZineAssetRecord, ZineDocumentV1 } from '../../types/fanzine_file.js'

export type CloudQuotaKind = 'images' | 'drafts'

export type CloudConflictInfo = {
  currentVersion: number
  updatedAt: string
}

export type UploadedCloudAsset = {
  sha256: string
  mimeType: ZineAssetRecord['mimeType']
  bytes: number
  naturalWidth?: number
  naturalHeight?: number
}

export type CloudImageUpload = {
  bytes: Uint8Array<ArrayBuffer>
  mimeType: 'image/png' | 'image/webp'
}

export type CreateCloudZineInput = {
  document: ZineDocumentV1
  title: string
  locale?: string
  uploadSession?: string
  cover?: CloudImageUpload | null
}

export type UpdateCloudZineInput = CreateCloudZineInput & {
  zineId: number
  expectedVersion: number
}

export type SaveCloudZineResult =
  | { kind: 'ok'; data: Data.Zine.Variants['forSaveResult'] }
  | { kind: 'conflict'; conflict: CloudConflictInfo }

export type PublishCloudZineInput = {
  zineId: number
  title: string
  description: string
  authorName: string
  allowDownloadFanzine: boolean
  cover?: CloudImageUpload | null
  ogImage?: Uint8Array<ArrayBuffer> | null
}

export type PublishCloudZineResult =
  { ok: true; data: Data.ZinePublication } | { ok: false; message?: string }

export type UnpublishCloudZineResult = { ok: true; data: Data.ZinePublication } | { ok: false }

export class CloudRequestError extends Error {
  constructor(
    readonly quota: CloudQuotaKind | null,
    readonly canUpgrade: boolean,
    message = 'Cloud request failed'
  ) {
    super(message)
  }
}

export interface CloudZinePort {
  uploadAsset(input: {
    bytes: Uint8Array<ArrayBuffer>
    uploadSession?: string
  }): Promise<UploadedCloudAsset>
  createZine(input: CreateCloudZineInput): Promise<Data.Zine.Variants['forSaveResult']>
  updateZine(input: UpdateCloudZineInput): Promise<SaveCloudZineResult>
  publishZine(input: PublishCloudZineInput): Promise<PublishCloudZineResult>
  unpublishZine(zineId: number): Promise<UnpublishCloudZineResult>
}
