import type { Data } from '@generated/data'
import { clearFilteredImages, forgetFilteredImages } from './image_filters.js'
import { fetchUntracedImage } from './zine_analytics_client.js'

const imageCache = new Map<string, Promise<HTMLImageElement>>()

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

export async function fetchZineImage(src: string, signal?: AbortSignal) {
  const signed = signedUrls.get(src)
  if (signed) {
    try {
      const response = await fetchUntracedImage(signed, { credentials: 'omit', signal })
      if (response.ok) return response
    } catch (error) {
      // Expired R2 URLs can fail CORS before the browser exposes the 403.
      if (signal?.aborted) throw error
    }
    if (signedUrls.get(src) === signed) signedUrls.delete(src)
  }
  return fetchUntracedImage(src, { credentials: 'same-origin', signal })
}

export function loadCachedHtmlImage(src: string): Promise<HTMLImageElement> {
  const cached = imageCache.get(src)
  if (cached) return cached

  const promise = new Promise<HTMLImageElement>((resolve, reject) => {
    if (typeof window === 'undefined') {
      reject(new Error('Images can only be loaded in the browser.'))
      return
    }

    const image = new Image()
    let signed = signedUrls.get(src)
    // A stable app path can redirect to a fresh R2 link after expiry or Save as copy.
    if (signed || src.startsWith('/')) image.crossOrigin = 'anonymous'
    image.onload = () => resolve(image)
    image.onerror = () => {
      if (signed) {
        if (signedUrls.get(src) === signed) signedUrls.delete(src)
        signed = undefined
        image.src = src
        return
      }
      if (imageCache.get(src) === promise) imageCache.delete(src)
      reject(new Error('An image of the zine could not be loaded.'))
    }
    image.src = signed ?? src
  })

  imageCache.set(src, promise)
  return promise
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
