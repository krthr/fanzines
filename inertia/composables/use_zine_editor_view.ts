import { computed, ref } from 'vue'
import { PAGE_IDS, type PageId } from '~/types/zine'
import { isDefaultPageStyle } from '~/utils/page_background'
import { useZineStore } from '~/composables/use_zine_store'
import { useZineDragState } from '~/composables/use_zine_drag_state'
import {
  getFacingPageId,
  type DigitalPdfLayout,
  type SocialCarouselAspect,
  type SocialCarouselBackdrop,
} from '~/utils/zine_layout'

export type EditorMode = 'design' | 'review'
export type SidebarView = 'reading' | 'sheet'
export type InspectorTab = 'page' | 'layouts'
export type ExportMode = 'print' | 'digital' | 'social'

// View state only: none of this is part of the zine, and none of it is exported.
const mode = ref<EditorMode>('design')
const sidebarView = ref<SidebarView>('reading')
const inspectorTab = ref<InspectorTab>('page')
const showFolded = ref(false)
const exportMode = ref<ExportMode>('print')
const digitalLayout = ref<DigitalPdfLayout>('pages')
const socialAspect = ref<SocialCarouselAspect>('4:5')
const socialBackdrop = ref<SocialCarouselBackdrop>('studio')
const socialSlideIndex = ref(0)
const prefersSpread = ref(true)
const isTemplatesModalOpen = ref(false)
const isPdfReadyOpen = ref(false)
const isEditingText = ref(false)

export function useZineEditorView() {
  const { state } = useZineStore()
  const { isDragActive, dragFileCount, dragStartPageId } = useZineDragState()

  const pageIndex = computed(() => PAGE_IDS.indexOf(state.value.selectedPageId))
  const previousPageId = computed<PageId | null>(() => PAGE_IDS[pageIndex.value - 1] ?? null)
  const nextPageId = computed<PageId | null>(() => PAGE_IDS[pageIndex.value + 1] ?? null)

  const facingPageId = computed(() => getFacingPageId(state.value.selectedPageId))
  const canShowSpread = computed(() => facingPageId.value !== null)
  const showsSpread = computed(() => prefersSpread.value && canShowSpread.value)

  const filledPageIds = computed(() =>
    PAGE_IDS.filter(
      (id) =>
        state.value.pageElementIds[id].length > 0 || !isDefaultPageStyle(state.value.pageStyles[id])
    )
  )

  // One image per page, from the start page onward, in reading order.
  const dropStartPageId = computed(() => dragStartPageId.value ?? state.value.selectedPageId)
  const dropTargetPageIds = computed<PageId[]>(() => {
    if (!isDragActive.value) return []

    const start = PAGE_IDS.indexOf(dropStartPageId.value)
    return PAGE_IDS.slice(start, start + (dragFileCount.value ?? 1))
  })

  function selectExportMode(next: ExportMode) {
    exportMode.value = next
    showFolded.value = false
  }

  function resetView() {
    mode.value = 'design'
    inspectorTab.value = 'page'
    showFolded.value = false
    exportMode.value = 'print'
    digitalLayout.value = 'pages'
    socialAspect.value = '4:5'
    socialBackdrop.value = 'studio'
    socialSlideIndex.value = 0
    isTemplatesModalOpen.value = false
    isPdfReadyOpen.value = false
    isEditingText.value = false
  }

  return {
    mode,
    sidebarView,
    inspectorTab,
    showFolded,
    exportMode,
    digitalLayout,
    socialAspect,
    socialBackdrop,
    socialSlideIndex,
    prefersSpread,
    isTemplatesModalOpen,
    isPdfReadyOpen,
    isEditingText,
    pageIndex,
    previousPageId,
    nextPageId,
    facingPageId,
    canShowSpread,
    showsSpread,
    filledPageIds,
    dropStartPageId,
    dropTargetPageIds,
    selectExportMode,
    resetView,
  }
}
