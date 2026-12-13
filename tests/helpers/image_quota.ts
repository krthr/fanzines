import { getActiveTest } from '@japa/runner'
import env from '#start/env'
import { urlFor } from '@adonisjs/core/services/url_builder'
import { extractInertiaPageFromHtml } from '#tests/helpers/entitlement_fixtures'
import {
  TINY_PNG_BYTES,
  createJpegWithExifBytes,
  createSampleZineDocument,
  signInTestUser,
} from '#tests/helpers/zine_fixtures'
import type { Data } from '../../.adonisjs/client/data.js'

const origin = `http://${process.env.HOST}:${process.env.PORT}`

// Drive's default disk stays on the test filesystem. Enable only the offline R2 signer.
export function useR2ImageSigning() {
  const previous = env.get('DRIVE_DISK')
  getActiveTest()!.cleanup(() => env.set('DRIVE_DISK', previous))
  env.set('DRIVE_DISK', 'r2')
}

export async function status(request: Promise<Response>) {
  const response = await request
  return response.status
}

export async function library(email = 'quota@example.com') {
  const { headers, user } = await signInTestUser(origin, email)
  const request = (path: string, method: string, body?: FormData) =>
    fetch(origin + path, { method, headers, body, redirect: 'manual' })

  function upload(format: 'png' | 'jpeg' = 'png', editor?: string) {
    const form = new FormData()
    if (editor) form.append('uploadSession', editor)
    if (format === 'jpeg') {
      form.append(
        'file',
        new Blob([new Uint8Array(createJpegWithExifBytes())], { type: 'image/jpeg' }),
        'other.jpg'
      )
    } else {
      form.append('file', new Blob([TINY_PNG_BYTES], { type: 'image/png' }), 'dot.png')
    }
    return request(urlFor.post('zine_assets.store').url, 'POST', form)
  }

  function save(hash?: string, id?: number, version = 1, editor?: string, cover?: Blob) {
    const form = new FormData()
    if (editor) form.append('uploadSession', editor)
    if (cover) form.append('cover', cover, 'cover.png')
    form.append('document', JSON.stringify(createSampleZineDocument({ assetSha256: hash })))
    if (!id) return request(urlFor.post('zines.store').url, 'POST', form)
    form.append('expectedVersion', String(version))
    return request(urlFor.patch('zines.update', { id }).url, 'PATCH', form)
  }

  async function quota() {
    const page = await fetch(origin + urlFor('zines.index'), {
      headers: { Cookie: headers.Cookie, Accept: 'text/html' },
    })
    return extractInertiaPageFromHtml<{ quota: Data.LibraryQuota }>(await page.text()).props.quota
  }

  async function createImageDraft() {
    const uploadResult = await upload()
    const { data: image } = (await uploadResult.json()) as { data: Data.ZineAsset }
    const saved = await save(image.sha256)
    const { data: draft } = (await saved.json()) as { data: { id: number } }
    return {
      hash: image.sha256,
      bytes: image.bytes.raw,
      id: draft.id,
    }
  }

  return {
    user,
    upload,
    save,
    quota,
    createImageDraft,
    readLibrary: () =>
      fetch(origin + urlFor('zines.index'), {
        headers: { Cookie: headers.Cookie, Accept: 'text/html' },
        redirect: 'manual',
      }),
    readEditor: (id: number) =>
      fetch(origin + urlFor('zines.edit', { id }), {
        headers: { Cookie: headers.Cookie, Accept: 'text/html' },
        redirect: 'manual',
      }),
    readImage: (id: number, sha256: string) =>
      request(urlFor('zine_draft_assets.show', { zine_id: id, sha256 }), 'GET'),
    destroy: (id: number) => request(urlFor.delete('zines.destroy', { id }).url, 'DELETE'),
    publish: (id: number, body?: FormData) =>
      request(urlFor.post('zine_publications.store', { zine_id: id }).url, 'POST', body),
    unpublish: (id: number) =>
      request(urlFor.delete('zine_publications.destroy', { zine_id: id }).url, 'DELETE'),
    duplicate: (id: number) => request(urlFor.post('zine_duplicates.store', { id }).url, 'POST'),
  }
}
