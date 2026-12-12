<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { DEFAULT_PAGE_STYLE, type PageId, type PageStyle, type ZineElement } from '~/types/zine'
import { useZineStore } from '~/composables/use_zine_store'
import { renderPageCanvas } from '~/utils/render_page'
import { isWebFont } from '~/utils/zine_fonts'

// A live, read-only render of one page: sidebar thumbnails, the mobile strip,
// the facing page on the canvas, and the shareable digital reader.
const props = defineProps<{
  pageId: PageId
  // Width in CSS pixels.
  width: number
  // Optional standalone page data (used by the public reader so it stays decoupled from editor state).
  elements?: ZineElement[]
  pageStyle?: PageStyle
  printSafeMargins?: boolean
}>()

const RENDER_DELAY_MS = 120
const MAX_PIXEL_RATIO = 2

const { state } = useZineStore()
const canvasRef = ref<HTMLCanvasElement | null>(null)

let isMounted = false
let renderVersion = 0
let renderTimeoutId: number | null = null

const elements = computed(() => {
  if (props.elements !== undefined) {
    return props.elements
  }

  return state.value.pageElementIds[props.pageId]
    .map((id) => state.value.elements[id])
    .filter((element): element is ZineElement => Boolean(element))
})

const pageStyle = computed(
  () => props.pageStyle ?? state.value.pageStyles[props.pageId] ?? DEFAULT_PAGE_STYLE
)

const renderKey = computed(() =>
  JSON.stringify([
    props.width,
    props.pageId,
    props.printSafeMargins,
    pageStyle.value,
    elements.value,
  ])
)

async function render() {
  const version = ++renderVersion

  try {
    const rendered = await renderPageCanvas(elements.value, {
      width: props.width,
      pixelRatio: Math.min(window.devicePixelRatio || 1, MAX_PIXEL_RATIO),
      pageStyle: pageStyle.value,
      safePrintPage: props.printSafeMargins ? props.pageId : undefined,
    })
    const canvas = canvasRef.value

    if (!rendered || !canvas || version !== renderVersion) return

    canvas.width = rendered.width
    canvas.height = rendered.height
    canvas.getContext('2d')?.drawImage(rendered, 0, 0)
  } catch {
    // An image that fails to load leaves the previous render in place.
  }
}

function scheduleRender(delay = RENDER_DELAY_MS) {
  if (!isMounted) return

  if (renderTimeoutId !== null) {
    window.clearTimeout(renderTimeoutId)
  }

  renderTimeoutId = window.setTimeout(() => {
    renderTimeoutId = null
    void render()
  }, delay)
}

function handleFontsLoadingDone() {
  if (!elements.value.some((element) => element.type === 'text' && isWebFont(element.fontFamily))) {
    return
  }

  scheduleRender()
}

onMounted(() => {
  isMounted = true
  document.fonts?.addEventListener?.('loadingdone', handleFontsLoadingDone)
  scheduleRender(0)
})

onBeforeUnmount(() => {
  isMounted = false
  renderVersion++
  document.fonts?.removeEventListener?.('loadingdone', handleFontsLoadingDone)

  if (renderTimeoutId !== null) {
    window.clearTimeout(renderTimeoutId)
  }
})

watch(renderKey, () => scheduleRender(), { flush: 'post' })
</script>

<template>
  <canvas
    ref="canvasRef"
    class="page-render"
    :style="{ background: pageStyle.backgroundColor }"
    aria-hidden="true"
  />
</template>

<style scoped>
.page-render {
  display: block;
  width: 100%;
  height: 100%;
  background: #fff;
}
</style>
