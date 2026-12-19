import { ZinePublicationStatus } from '#values/zine_publication_status'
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

export async function status(request: Promise<Response>) {
  const response = await request
  return response.status
}

export async function library(email = 'quota@example.com') {
  const { headers, user } = await signInTestUser(origin, email)
  const request = (path: string, method: string, body?: FormData) =>
    fetch(origin + path, { method, headers, body, redirect: 'manual' })

  const readPage = (path: string) =>
    fetch(origin + path, {
      headers: { Cookie: headers.Cookie, Accept: 'text/html' },
      redirect: 'manual',
    })

  function uploadBytes(
    bytes: Uint8Array,
    filename = 'dot.png',
    mimeType = 'image/png',
    editor?: string
  ) {
    const form = new FormData()
    if (editor) form.append('uploadSession', editor)
    form.append('file', new Blob([new Uint8Array(bytes)], { type: mimeType }), filename)
    return request(urlFor.post('zine_assets.store').url, 'POST', form)
  }

  function upload(format: 'png' | 'jpeg' = 'png', editor?: string) {
    if (format === 'jpeg') {
      return uploadBytes(createJpegWithExifBytes(), 'other.jpg', 'image/jpeg', editor)
    }
    return uploadBytes(TINY_PNG_BYTES, 'dot.png', 'image/png', editor)
  }

  function save(
    hash?: string,
    id?: number,
    version = 1,
    editor?: string,
    cover?: Blob,
    handoffKey?: string
  ) {
    const form = new FormData()
    if (editor) form.append('uploadSession', editor)
    if (handoffKey && !id) form.append('handoffKey', handoffKey)
    if (cover) form.append('cover', cover, 'cover.png')
    form.append('document', JSON.stringify(createSampleZineDocument({ assetSha256: hash })))
    if (!id) return request(urlFor.post('zines.store').url, 'POST', form)
    form.append('expectedVersion', String(version))
    return request(urlFor.patch('zines.update', { id }).url, 'PATCH', form)
  }

  async function quota() {
    const page = await readPage(urlFor('zines.index'))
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
    uploadBytes,
    save,
    quota,
    createImageDraft,
    readPage,
    request,
    readImage: (id: number, sha256: string) =>
      request(urlFor('zine_draft_assets.show', { zine_id: id, sha256 }), 'GET'),
    destroy: (id: number) => request(urlFor.delete('zines.destroy', { id }).url, 'DELETE'),
    publish: (id: number, body = new FormData(), { version = 1, revision = 0 } = {}) => {
      body.set('expectedVersion', String(version))
      body.set('expectedRevision', String(revision))
      return request(urlFor.post('zine_publications.store', { zine_id: id }).url, 'POST', body)
    },
    // flow-allow flow-design-tests: only the previous release could create a retained private copy.
    retainPreviousPublication: (id: number) =>
      user
        .related('zinePublications')
        .query()
        .where('zineId', id)
        .update({ status: ZinePublicationStatus.UNPUBLISHED }),
    unpublish: (id: number, expectedRevision = 1) => {
      const body = new FormData()
      body.set('expectedRevision', String(expectedRevision))
      body.set('confirmRemoval', 'true')
      return request(
        urlFor.delete('zine_publications.destroy', { zine_id: id }).url,
        'DELETE',
        body
      )
    },
    duplicate: (id: number) => request(urlFor.post('zine_duplicates.store', { id }).url, 'POST'),
  }
}
