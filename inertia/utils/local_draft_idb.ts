import type { ZineSnapshot } from '~/composables/use_zine_store'
import { isFillableShapeElement } from '~/types/zine'
import { draftTransaction } from '~/utils/draft_transaction'

const DB_NAME = 'fanzines-local'

export class LocalDraftConflict extends Error {}

export function draftOwner(userId?: number) {
  return userId === undefined ? 'guest' : `user:${userId}`
}

export function hasLocalDraft(owner: string) {
  return draftTransaction(DB_NAME, 'readonly', (store) => {
    const request = store.getKey(owner)
    return () => request.result !== undefined
  })
}

export function readLocalDraft(owner: string) {
  return draftTransaction(DB_NAME, 'readonly', (store) => {
    const draft = store.get(owner)
    const images = store.get([owner, 'images'])
    const revision = store.get([owner, 'revision'])
    return () => ({
      snapshot: draft.result as ZineSnapshot | undefined,
      images: images.result as Map<string, Blob> | undefined,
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

export function restoreImages(snapshot: ZineSnapshot, images?: Map<string, Blob>) {
  const sources = imageSources(snapshot)
  for (const image of sources) {
    if (!(images?.get(image.src) instanceof Blob)) throw new Error('Missing local image')
  }
  for (const image of sources) {
    image.src = URL.createObjectURL(images!.get(image.src)!)
  }
}

// Image bytes live under a separate key so typing never rewrites all the photos.
export async function collectImages(snapshot: ZineSnapshot, previous: Map<string, Blob>) {
  const sources = new Set(imageSources(snapshot).map((image) => image.src))
  if (sources.size === previous.size && [...sources].every((src) => previous.has(src))) {
    return previous
  }
  const images = new Map<string, Blob>()
  for (const src of sources) {
    const existing = previous.get(src)
    if (existing) {
      images.set(src, existing)
      continue
    }
    const response = await fetch(src)
    if (!response.ok) throw new Error('Could not read local image')
    images.set(src, await response.blob())
  }
  return images
}

export async function writeLocalDraft(
  owner: string,
  expected: number,
  snapshot?: ZineSnapshot,
  images?: Map<string, Blob>
) {
  // Keep the revision even after discard so a stale tab cannot recreate the draft.
  const committed = await draftTransaction(DB_NAME, 'readwrite', (store) => {
    const request = store.get([owner, 'revision'])
    request.onsuccess = () => {
      if ((request.result ?? 0) !== expected) return
      store.put(expected + 1, [owner, 'revision'])
      if (!snapshot) {
        store.delete(owner)
        store.delete([owner, 'images'])
        return
      }
      store.put(snapshot, owner)
      if (images) store.put(images, [owner, 'images'])
    }
    return () => (request.result ?? 0) === expected
  })
  if (!committed) throw new LocalDraftConflict()
  return expected + 1
}
