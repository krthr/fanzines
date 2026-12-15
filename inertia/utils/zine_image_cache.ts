import type { Data } from '@generated/data'
import { rewriteSyncedAssetUrls } from './cloud_asset_urls.js'
import { clearFilteredImages, forgetFilteredImages } from './image_filters.js'
import { EditorOperation } from './editor_operation.js'
import {
  fetchWithoutTracing,
  withPostHog,
  hasPostHogConfig,
  captureZineException,
} from './zine_analytics_client.js'

type CachedImage = { image: Promise<HTMLImageElement>; original?: Promise<Blob | null> }
const imageCache = new Map<string, CachedImage>()

// The document, undo history and save-as-copy logic always use stable app paths.
// Temporary links only live alongside the current document's decoded images.
const signedUrls = new Map<string, string>()

export function setSignedImageUrls(
  source: Pick<Data.Zine.Variants['forEditor'], 'assetUrls' | 'signedAssetUrls'>
) {
  signedUrls.clear()
  for (const [hash, signed] of Object.entries(source.signedAssetUrls ?? {})) {
    const path = source.assetUrls[hash]
    if (path) signedUrls.set(path, signed)
  }
}

export function rewriteCachedImageUrls(transform: (src: string) => string) {
  // Save as new copy changes the owning draft path but keeps the same asset hashes.
  rewriteSyncedAssetUrls(signedUrls, transform)
  rewriteSyncedAssetUrls(imageCache, transform)
}

export async function readZineImage(
  src: string,
  signal?: AbortSignal,
  operation?: EditorOperation
): Promise<Blob | null> {
  signal?.throwIfAborted()
  const original = imageCache.get(src)?.original
  if (operation) operation.cacheHit = Boolean(original)
  if (original) return original

  const signed = signedUrls.get(src)
  if (operation) operation.signedAttempted = Boolean(signed)
  if (signed) {
    try {
      const response = await fetchWithoutTracing(signed, { credentials: 'same-origin', signal })
      if (response.ok) {
        const blob = await response.blob()
        operation?.response(response)
        return blob
      }
    } catch (error) {
      // Expired R2 URLs can fail CORS before the browser exposes the 403.
      if (signal?.aborted) throw error
    }
    if (signedUrls.get(src) === signed) signedUrls.delete(src)
  }
  if (operation) operation.fallbackAttempted = Boolean(signed)
  const response = await fetchWithoutTracing(src, { credentials: 'same-origin', signal })
  operation?.response(response)
  return response.ok ? response.blob() : null
}

function loadImage(src: string, operation?: EditorOperation): Promise<HTMLImageElement> {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    if (typeof window === 'undefined') {
      reject(new Error('Images can only be loaded in the browser.'))
      return
    }

    const image = new Image()
    let signed = signedUrls.get(src)
    if (operation) operation.signedAttempted = Boolean(signed)
    // A stable app path can redirect to a fresh R2 link after expiry or Save as copy.
    if (signed || src.startsWith('/')) image.crossOrigin = 'anonymous'
    image.onload = () => resolve(image)
    image.onerror = () => {
      if (signed) {
        if (signedUrls.get(src) === signed) signedUrls.delete(src)
        if (operation) operation.fallbackAttempted = true
        signed = undefined
        image.src = src
        return
      }
      reject(new Error('An image of the zine could not be loaded.'))
    }
    image.src = signed ?? src
  })
}

async function loadDraftImage(blob: Blob | null, operation?: EditorOperation) {
  if (!blob) throw new Error('An image of the zine could not be loaded.')
  if (operation) operation.stage = 'image_decode'
  const url = URL.createObjectURL(blob)
  try {
    return await loadImage(url)
  } finally {
    URL.revokeObjectURL(url)
  }
}

export function loadCachedHtmlImage(src: string): Promise<HTMLImageElement> {
  const cached = imageCache.get(src)
  if (cached) return cached.image

  // Share the original bytes with editable exports, even while the draft is loading.
  const draft = src.startsWith('/zines/')
  const operation = hasPostHogConfig()
    ? new EditorOperation(draft ? 'read_asset' : 'image_load', src)
    : undefined
  if (operation) operation.cacheHit = false
  const original = draft ? readZineImage(src, undefined, operation) : undefined
  const loaded = original
    ? original.then((blob) => loadDraftImage(blob, operation))
    : loadImage(src, operation)
  const image = loaded.catch((error) => {
    // The draft may have been copied while the request was in flight.
    for (const [key, entry] of imageCache) {
      if (entry.image === image) imageCache.delete(key)
    }
    if (operation) {
      const payload = {
        ...operation.failure(error),
        app: 'fanzines',
        surface: 'client',
        app_version: import.meta.env.VITE_APP_VERSION,
        error_source: 'zine_image_load',
      }
      withPostHog((client) => client.capture('zine_image_load_failed', payload))
      captureZineException(new Error('Image failed at ' + operation.stage), payload)
    }
    throw error
  })
  imageCache.set(src, { image, original })
  return image
}

export function forgetCachedHtmlImage(src: string) {
  imageCache.delete(src)
  forgetFilteredImages(src)
}

export function clearCachedHtmlImages() {
  signedUrls.clear()
  imageCache.clear()
  clearFilteredImages()
}
