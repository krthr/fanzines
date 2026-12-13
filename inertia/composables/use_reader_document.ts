import { computed, onBeforeMount, onBeforeUnmount, watch } from 'vue'
import type { Data } from '@generated/data'
import type { ZineDocumentV1 } from '~/types/fanzine_file'
import { PAGE_IDS, type PageId, type PageStyle, type ZineElement } from '~/types/zine'
import { clearCachedHtmlImages, setSignedImageUrls } from '~/utils/zine_image_cache'
import { hydrateZineDocumentToState } from '~/utils/fanzine_format'

export function useReaderDocument(
  source: () => Pick<
    Data.ZinePublication.Variants['forReader'],
    'document' | 'assetUrls' | 'signedAssetUrls'
  >
) {
  onBeforeMount(() => {
    watch(
      source,
      (document) => {
        clearCachedHtmlImages()
        setSignedImageUrls(document)
      },
      { immediate: true }
    )
  })
  onBeforeUnmount(clearCachedHtmlImages)

  const hydrated = computed(() => {
    const doc = source().document as ZineDocumentV1
    const assetUrls = source().assetUrls ?? {}
    return hydrateZineDocumentToState(doc, (assetId) => {
      const record = doc.assets?.[assetId]
      return {
        src: assetUrls[assetId] ?? '',
        naturalWidth: record?.naturalWidth,
        naturalHeight: record?.naturalHeight,
      }
    })
  })

  const elementsByPage = computed(() => {
    const map = {} as Record<PageId, ZineElement[]>
    for (const pageId of PAGE_IDS) {
      map[pageId] = (hydrated.value.pageElementIds[pageId] ?? [])
        .map((id) => hydrated.value.elements[id])
        .filter((element): element is ZineElement => Boolean(element))
    }
    return map
  })

  const pageStyles = computed<Record<PageId, PageStyle>>(() => hydrated.value.pageStyles)

  return { hydrated, elementsByPage, pageStyles }
}
