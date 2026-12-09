<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import type { CSSProperties } from 'vue'
import { useI18n } from '~/composables/use_i18n'
import { getPageNumber, type PageId } from '~/types/zine'
import { useZineStore } from '~/composables/use_zine_store'
import { useTrackedZinePageSelection } from '~/composables/use_tracked_zine_page_selection'
import { useZinePageLabels } from '~/composables/use_zine_page_labels'
import { renderSheetBlob } from '~/utils/render_sheet'
import { isWebFont } from '~/utils/zine_fonts'
import {
  A4_W_MM,
  EXPORT_PIXEL_RATIO,
  IMPOSED_PAGE_IDS,
  IMPOSITION_SLOTS,
  PX_PER_MM,
} from '~/utils/zine_layout'
import Icon from '~/components/ui/icon.vue'

// The imposed A4 sheet. Small in the sidebar ("Pliego"), large in review, where
// its guides follow what the PDF will carry.
const props = defineProps<{ review?: boolean }>()
const emit = defineEmits<{ select: [pageId: PageId] }>()

const PREVIEW_RENDER_DELAY_MS = 140
const REVIEW_MIN_PX_PER_MM = 2.75
const MAX_REVIEW_PIXEL_RATIO = 3
const MAX_REVIEW_CANVAS_WIDTH = Math.round(A4_W_MM * PX_PER_MM * EXPORT_PIXEL_RATIO)
const RESIZE_RENDER_THRESHOLD_PX = 24

const { t } = useI18n()
const { state } = useZineStore()
const { selectTrackedPage } = useTrackedZinePageSelection()
const { pageLabel, pageName } = useZinePageLabels()
const sheetRef = ref<HTMLElement | null>(null)
const previewImageUrl = ref('')
const renderFailed = ref(false)

let isMounted = false
let renderVersion = 0
let renderTimeoutId: number | null = null
let resizeObserver: ResizeObserver | null = null
let lastRenderedWidth = 0

const showGuides = computed(() =>
  props.review ? state.value.exportGuides : state.value.previewGuides
)

const renderKey = computed(() =>
  JSON.stringify({
    elements: state.value.elements,
    pageElementIds: state.value.pageElementIds,
    pageStyles: state.value.pageStyles,
  })
)

// "Portada", "p. 1": the label printed on a slot of the small sheet.
function slotLabel(pageId: PageId) {
  const number = getPageNumber(pageId)
  return number === null ? pageLabel(pageId) : t('pages.abbr', { n: number })
}

function slotStyle(pageId: PageId): CSSProperties {
  const slot = IMPOSITION_SLOTS[pageId]
  return {
    left: `${slot.col * 25}%`,
    top: `${slot.row * 50}%`,
    width: '25%',
    height: '50%',
  }
}

function choosePage(pageId: PageId) {
  selectTrackedPage(pageId, { input_method: props.review ? 'review_sheet' : 'sheet_preview' })
  emit('select', pageId)
}

function getRenderOptions() {
  if (!props.review) {
    return { pxPerMm: 2, pixelRatio: 1 }
  }

  const measuredWidth = Math.round(sheetRef.value?.getBoundingClientRect().width ?? 0)
  lastRenderedWidth = measuredWidth

  const cssWidth = Math.max(measuredWidth, A4_W_MM * REVIEW_MIN_PX_PER_MM)
  const dpr = Math.min(window.devicePixelRatio || 1, MAX_REVIEW_PIXEL_RATIO)
  const pixelRatio = Math.min(dpr, MAX_REVIEW_CANVAS_WIDTH / cssWidth)

  return {
    pxPerMm: cssWidth / A4_W_MM,
    pixelRatio,
  }
}

async function renderPreview() {
  const version = ++renderVersion

  try {
    const blob = await renderSheetBlob(state.value, getRenderOptions())

    if (!blob) throw new Error('The sheet preview could not be rendered.')

    const imageUrl = URL.createObjectURL(blob)

    if (version !== renderVersion) {
      URL.revokeObjectURL(imageUrl)
      return
    }

    if (previewImageUrl.value) {
      URL.revokeObjectURL(previewImageUrl.value)
    }

    previewImageUrl.value = imageUrl
    renderFailed.value = false
  } catch {
    if (version !== renderVersion) return

    if (previewImageUrl.value) {
      URL.revokeObjectURL(previewImageUrl.value)
    }

    previewImageUrl.value = ''
    renderFailed.value = true
  }
}

function schedulePreviewRender() {
  if (!isMounted || typeof window === 'undefined') return

  if (renderTimeoutId !== null) {
    window.clearTimeout(renderTimeoutId)
  }

  renderTimeoutId = window.setTimeout(() => {
    renderTimeoutId = null
    void renderPreview()
  }, PREVIEW_RENDER_DELAY_MS)
}

function handleFontsLoadingDone() {
  const hasWebFontText = Object.values(state.value.elements).some(
    (element) => element.type === 'text' && isWebFont(element.fontFamily)
  )
  if (!hasWebFontText) return

  schedulePreviewRender()
}

onMounted(() => {
  isMounted = true
  document.fonts?.addEventListener?.('loadingdone', handleFontsLoadingDone)

  if (props.review && sheetRef.value && typeof ResizeObserver !== 'undefined') {
    resizeObserver = new ResizeObserver(() => {
      const nextWidth = Math.round(sheetRef.value?.getBoundingClientRect().width ?? 0)
      if (!nextWidth || Math.abs(nextWidth - lastRenderedWidth) < RESIZE_RENDER_THRESHOLD_PX) {
        return
      }

      schedulePreviewRender()
    })
    resizeObserver.observe(sheetRef.value)
  }

  schedulePreviewRender()
})

onBeforeUnmount(() => {
  isMounted = false
  renderVersion++
  document.fonts?.removeEventListener?.('loadingdone', handleFontsLoadingDone)
  resizeObserver?.disconnect()
  resizeObserver = null

  if (renderTimeoutId !== null) {
    window.clearTimeout(renderTimeoutId)
  }

  if (previewImageUrl.value) {
    URL.revokeObjectURL(previewImageUrl.value)
  }
})

watch(renderKey, schedulePreviewRender, { flush: 'post' })
</script>

<template>
  <div ref="sheetRef" class="sheet" :class="{ 'is-review': review }" data-testid="sheet-preview">
    <img
      v-if="previewImageUrl && !renderFailed"
      :src="previewImageUrl"
      :alt="t('editor.review.sheetAlt')"
      class="sheet-image"
      draggable="false"
    />

    <button
      v-for="pageId in IMPOSED_PAGE_IDS"
      :key="pageId"
      type="button"
      class="slot"
      :class="{ 'is-active': !review && state.selectedPageId === pageId }"
      :style="slotStyle(pageId)"
      :title="review ? t('editor.canvas.editPage', { page: pageName(pageId) }) : undefined"
      @click="choosePage(pageId)"
    >
      <span
        v-if="!review"
        class="slot-label"
        :class="{ 'is-shown': showGuides || state.selectedPageId === pageId }"
      >
        {{ slotLabel(pageId) }}
      </span>
      <span class="sr-only">{{ pageLabel(pageId) }}</span>
    </button>

    <template v-if="showGuides">
      <span class="guide fold-v" style="left: 25%" />
      <span class="guide fold-v" style="left: 50%" />
      <span class="guide fold-v" style="left: 75%" />
      <span class="guide fold-h" style="left: 0; width: 25%" />
      <span class="guide fold-h" style="right: 0; width: 25%" />
      <span class="guide cut" />
      <span v-if="review" class="cut-label">
        <Icon name="i-lucide-scissors" aria-hidden="true" />
        {{ t('editor.review.cut') }}
      </span>
    </template>
  </div>
</template>

<style scoped>
.sheet {
  --cut: var(--mc-accent);
  position: relative;
  width: 100%;
  aspect-ratio: 297 / 210;
  border: 1px solid var(--mc-line);
  background: #ffffff;
  box-shadow: 0 2px 8px rgb(21 23 22 / 8%);
}

.sheet.is-review {
  border: 0;
  box-shadow:
    0 24px 60px rgb(7 18 15 / 44%),
    0 2px 6px rgb(7 18 15 / 22%);
}

.sheet-image {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: fill;
  user-select: none;
}

.slot {
  position: absolute;
  z-index: 1;
  padding: 0;
  overflow: hidden;
  border: 0;
  background: transparent;
  text-align: left;
}

.slot:hover,
.slot:focus-visible {
  box-shadow: inset 0 0 0 2px var(--mc-accent);
}

.slot:focus-visible {
  outline: 0;
}

.slot.is-active {
  box-shadow: inset 0 0 0 2px var(--mc-accent);
}

.slot-label {
  position: absolute;
  top: 3px;
  left: 3px;
  max-width: calc(100% - 6px);
  padding: 1px 4px;
  overflow: hidden;
  border-radius: 2px;
  background: var(--mc-ink);
  color: #ffffff;
  font-family: var(--mc-font-mono);
  font-size: 9px;
  line-height: 11px;
  opacity: 0;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.slot.is-active .slot-label {
  background: var(--mc-accent);
  color: #ffffff;
}

.slot-label.is-shown,
.slot:hover .slot-label,
.slot:focus-visible .slot-label {
  opacity: 1;
}

.guide {
  position: absolute;
  z-index: 2;
  pointer-events: none;
}

.guide.fold-v {
  top: 0;
  bottom: 0;
  border-left: 1px dashed rgb(0 163 255 / 55%);
}

.guide.fold-h {
  top: 50%;
  border-top: 1px dashed rgb(0 163 255 / 55%);
}

.guide.cut {
  top: 50%;
  right: 25%;
  left: 25%;
  height: 2px;
  background: var(--cut);
  transform: translateY(-1px);
}

.cut-label {
  position: absolute;
  top: calc(50% - 13px);
  left: 44.75%;
  z-index: 3;
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 3px 8px;
  border-radius: 999px;
  background: var(--cut);
  color: #ffffff;
  font-family: var(--mc-font-mono);
  font-size: 10.5px;
  font-weight: 600;
  line-height: 14px;
  pointer-events: none;
}

.cut-label .iconify {
  width: 12px;
  height: 12px;
}
</style>
