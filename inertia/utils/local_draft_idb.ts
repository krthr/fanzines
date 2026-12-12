import type { ZineSnapshot } from '~/composables/use_zine_store'
import { isFillableShapeElement } from '~/types/zine'
import { canAccessDraft } from '~/utils/draft_session'
import { draftTransaction } from '~/utils/draft_transaction'

const DB_NAME = 'fanzines-local'

// WebKit can reject Blob writes in private browsing. Store the bytes and MIME
// type, and keep the on-disk key stable across each new set of browser URLs.
type StoredImage = { key: string; bytes: ArrayBuffer; type: string }
export type DraftImages = Map<string, StoredImage>

export class LocalDraftConflict extends Error {}

export function hasLocalDraft(owner: string) {
  if (!canAccessDraft(owner)) return Promise.resolve(false)
  return draftTransaction(DB_NAME, 'readonly', (store) => {
    const request = store.getKey(owner)
    return () => request.result !== undefined
  })
}

export function readLocalDraft(owner: string) {
  if (!canAccessDraft(owner)) throw new Error('Draft account changed')
  return draftTransaction(DB_NAME, 'readonly', (store) => {
    const draft = store.get(owner)
    const images = store.get([owner, 'images'])
    const revision = store.get([owner, 'revision'])
    return () => ({
      snapshot: draft.result as ZineSnapshot | undefined,
      images: images.result as StoredImage[] | undefined,
      revision: (revision.result as number | undefined) ?? 0,
    })
  })
}

function imageSources(snapshot: ZineSnapshot) {
  return Object.values(snapshot.elements).flatMap((element) => {
    if (element.type === 'image') return [element]
    if (isFillableShapeElement(element) && element.fillImage) return [element.fillImage]
    return []
  })
}

export function restoreImages(snapshot: ZineSnapshot, images: StoredImage[] = []) {
  const stored = new Map(images.map((image) => [image.key, image]))
  const sources = imageSources(snapshot)
  for (const image of sources) {
    if (!(stored.get(image.src)?.bytes instanceof ArrayBuffer))
      throw new Error('Missing local image')
  }
  const live: DraftImages = new Map()
  const urls = new Map<string, string>()
  for (const image of sources) {
    const asset = stored.get(image.src)!
    let url = urls.get(asset.key)
    if (!url) {
      url = URL.createObjectURL(new Blob([asset.bytes], { type: asset.type }))
      urls.set(asset.key, url)
      live.set(url, asset)
    }
    image.src = url
  }
  return live
}

// Only the detached snapshot receives stable keys. The canvas keeps its live URLs.
export async function collectImages(snapshot: ZineSnapshot, previous: DraftImages) {
  const images: DraftImages = new Map()
  for (const image of imageSources(snapshot)) {
    const src = image.src
    let asset = previous.get(src) ?? images.get(src)
    if (!asset) {
      const response = await fetch(src)
      if (!response.ok) throw new Error('Could not read local image')
      asset = {
        key: src,
        bytes: await response.arrayBuffer(),
        type: response.headers.get('Content-Type') ?? '',
      }
    }
    images.set(src, asset)
    image.src = asset.key
  }
  if (images.size === previous.size && [...images.keys()].every((src) => previous.has(src)))
    return previous
  return images
}

export async function writeLocalDraft(
  owner: string,
  expected: number,
  snapshot?: ZineSnapshot,
  images?: DraftImages
) {
  // Keep the revision even after discard so a stale tab cannot recreate the draft.
  const committed = await draftTransaction(DB_NAME, 'readwrite', (store) => {
    const request = store.get([owner, 'revision'])
    request.onsuccess = () => {
      if (!canAccessDraft(owner) || (request.result ?? 0) !== expected) return
      store.put(expected + 1, [owner, 'revision'])
      if (!snapshot) {
        store.delete(owner)
        store.delete([owner, 'images'])
        return
      }
      store.put(snapshot, owner)
      if (images?.size) store.put([...images.values()], [owner, 'images'])
      else if (images) store.delete([owner, 'images'])
    }
    return () => canAccessDraft(owner) && (request.result ?? 0) === expected
  })
  if (!committed) throw new LocalDraftConflict()
  return expected + 1
}
