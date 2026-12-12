import { isFillableShapeElement, type ZineElement } from '../types/zine.js'

const DRAFT_ASSET_URL_RE = /^\/zines\/(\d+)\/assets\/([^/?#]+)$/

export function rewriteCloudAssetUrl(
  src: string,
  toZineId: number,
  allowedAssetIds?: ReadonlySet<string>
): string {
  const match = DRAFT_ASSET_URL_RE.exec(src)
  if (!match) {
    return src
  }

  const [, fromZineId, assetId] = match
  if (Number(fromZineId) === toZineId) {
    return src
  }

  if (allowedAssetIds && !allowedAssetIds.has(assetId)) {
    return src
  }

  return `/zines/${toZineId}/assets/${assetId}`
}

export function rewriteElementsImageSrcs(
  elements: Record<string, ZineElement>,
  transform: (src: string) => string
): Set<string> {
  const replacedSrcs = new Set<string>()

  for (const [id, element] of Object.entries(elements)) {
    if (element.type === 'image') {
      const nextSrc = transform(element.src)
      if (nextSrc !== element.src) {
        replacedSrcs.add(element.src)
        elements[id] = { ...element, src: nextSrc }
      }
      continue
    }

    if (isFillableShapeElement(element) && element.fillImage) {
      const nextSrc = transform(element.fillImage.src)
      if (nextSrc !== element.fillImage.src) {
        replacedSrcs.add(element.fillImage.src)
        elements[id] = {
          ...element,
          fillImage: {
            ...element.fillImage,
            src: nextSrc,
          },
        }
      }
    }
  }

  return replacedSrcs
}

export function rewriteSyncedAssetUrls<T>(
  syncedSrcToAsset: Map<string, T>,
  transform: (src: string) => string
): boolean {
  const updates: Array<[string, string, T]> = []

  for (const [src, info] of syncedSrcToAsset.entries()) {
    const nextSrc = transform(src)
    if (nextSrc !== src) {
      updates.push([src, nextSrc, info])
    }
  }

  if (updates.length === 0) {
    return false
  }

  for (const [oldSrc, nextSrc, info] of updates) {
    syncedSrcToAsset.delete(oldSrc)
    syncedSrcToAsset.set(nextSrc, info)
  }

  return true
}
