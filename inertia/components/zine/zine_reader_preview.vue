<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref } from 'vue'
import type { CSSProperties } from 'vue'
import { useI18n } from '~/composables/use_i18n'
import { getPageNumber, type PageId } from '~/types/zine'
import { PAGE_H, PAGE_W, READING_SPREADS } from '~/utils/zine_layout'
import { useTrackedZinePageSelection } from '~/composables/use_tracked_zine_page_selection'
import { useZinePageLabels } from '~/composables/use_zine_page_labels'
import ZinePageRender from '~/components/zine/zine_page_render.vue'
import Icon from '~/components/ui/icon.vue'

type TurnDirection = 'forward' | 'backward'

const props = defineProps<{
  compact?: boolean
}>()

const emit = defineEmits<{
  select: [pageId: PageId]
}>()

const PAGE_RATIO = PAGE_H / PAGE_W
const MIN_PAGE_WIDTH = 120
const MAX_PAGE_WIDTH_DESKTOP = 420
const MAX_PAGE_WIDTH_MOBILE = 260
const SWIPE_THRESHOLD_PX = 44
const SWIPE_CLICK_SUPPRESS_MS = 250

const { t } = useI18n()
const { selectTrackedPage } = useTrackedZinePageSelection()
const { pageLabel, pageName, pageShortLabel } = useZinePageLabels()

const stageRef = ref<HTMLElement | null>(null)
const spreadIndex = ref(0)
const turnDirection = ref<TurnDirection>('forward')
const stageSize = reactive({ width: 0, height: 0 })

let resizeObserver: ResizeObserver | null = null
let swipeStart: { pointerId: number; x: number; y: number } | null = null
let suppressClickUntil = 0

const spreads = computed(() =>
  READING_SPREADS.map(([left, right], index) => {
    const isDouble = left !== null && right !== null

    if (isDouble) {
      const leftNumber = getPageNumber(left)
      const rightNumber = getPageNumber(right)
      return {
        index,
        left,
        right,
        isDouble,
        shortLabel: `${leftNumber}–${rightNumber}`,
        fullLabel: t('editor.review.reader.spreadPages', {
          left: leftNumber,
          right: rightNumber,
        }),
      }
    }

    const soloPage = (left ?? right)!
    return {
      index,
      left,
      right,
      isDouble,
      shortLabel: pageShortLabel(soloPage),
      fullLabel: pageLabel(soloPage),
    }
  })
)

const currentSpread = computed(() => spreads.value[spreadIndex.value] ?? spreads.value[0])
const canGoPrevious = computed(() => spreadIndex.value > 0)
const canGoNext = computed(() => spreadIndex.value < READING_SPREADS.length - 1)
const transitionName = computed(() =>
  turnDirection.value === 'forward' ? 'flip-forward' : 'flip-backward'
)

const visiblePages = computed<PageId[]>(() => {
  const spread = currentSpread.value
  return [spread.left, spread.right].filter((pageId): pageId is PageId => pageId !== null)
})

const pageWidth = computed(() => {
  const { width, height } = stageSize
  if (!width) {
    return props.compact ? 160 : 300
  }

  const widthBudget = (width - (props.compact ? 18 : 28)) / 2
  if (props.compact || !height) {
    return Math.round(Math.max(MIN_PAGE_WIDTH, Math.min(widthBudget, MAX_PAGE_WIDTH_MOBILE)))
  }

  const heightBudget = (height - 24) / PAGE_RATIO
  const fit = Math.min(widthBudget, heightBudget)
  return Math.round(Math.max(MIN_PAGE_WIDTH, Math.min(fit, MAX_PAGE_WIDTH_DESKTOP)))
})

const pageHeight = computed(() => Math.round(pageWidth.value * PAGE_RATIO))

const pageBoxStyle = computed<CSSProperties>(() => ({
  width: `${pageWidth.value}px`,
  height: `${pageHeight.value}px`,
}))

function goToSpread(index: number) {
  if (index < 0 || index >= READING_SPREADS.length) return
  if (index === spreadIndex.value) return

  turnDirection.value = index > spreadIndex.value ? 'forward' : 'backward'
  spreadIndex.value = index
}

function goPrevious() {
  goToSpread(spreadIndex.value - 1)
}

function goNext() {
  goToSpread(spreadIndex.value + 1)
}

function choosePage(pageId: PageId) {
  if (typeof performance !== 'undefined' && performance.now() < suppressClickUntil) {
    return
  }

  selectTrackedPage(pageId, { input_method: 'review_reader' })
  emit('select', pageId)
}

function handleStagePointerDown(event: PointerEvent) {
  if (event.button !== 0) return

  swipeStart = {
    pointerId: event.pointerId,
    x: event.clientX,
    y: event.clientY,
  }
}

function handleStagePointerUp(event: PointerEvent) {
  if (!swipeStart || swipeStart.pointerId !== event.pointerId) return

  const dx = event.clientX - swipeStart.x
  const dy = event.clientY - swipeStart.y
  swipeStart = null

  if (Math.abs(dx) < SWIPE_THRESHOLD_PX) return
  if (Math.abs(dx) <= Math.abs(dy) * 1.2) return

  suppressClickUntil = performance.now() + SWIPE_CLICK_SUPPRESS_MS

  if (dx < 0) {
    goNext()
    return
  }

  goPrevious()
}

function handleStagePointerCancel() {
  swipeStart = null
}

function handleKeydown(event: KeyboardEvent) {
  if (event.metaKey || event.ctrlKey || event.altKey) return
  if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return

  const target = event.target as HTMLElement | null
  const isTyping = target?.matches(
    'textarea, select, [contenteditable="true"], input:not([type="radio"], [type="range"])'
  )
  if (isTyping) return

  const inMenu = Boolean(target?.closest('[role="menu"], [role="listbox"]'))
  if (inMenu) return

  if (document.querySelector('[role="dialog"], [role="alertdialog"]')) return

  event.preventDefault()

  if (event.key === 'ArrowRight') {
    goNext()
    return
  }

  goPrevious()
}

function measureStage() {
  const element = stageRef.value
  if (!element) return

  const rect = element.getBoundingClientRect()
  const nextWidth = Math.round(rect.width)
  const nextHeight = Math.round(rect.height)

  if (nextWidth !== stageSize.width) {
    stageSize.width = nextWidth
  }

  if (nextHeight !== stageSize.height) {
    stageSize.height = nextHeight
  }
}

onMounted(() => {
  measureStage()

  if (stageRef.value && typeof ResizeObserver !== 'undefined') {
    resizeObserver = new ResizeObserver(measureStage)
    resizeObserver.observe(stageRef.value)
  }

  window.addEventListener('keydown', handleKeydown)
  window.addEventListener('pointerup', handleStagePointerUp)
  window.addEventListener('pointercancel', handleStagePointerCancel)
})

onBeforeUnmount(() => {
  resizeObserver?.disconnect()
  resizeObserver = null
  window.removeEventListener('keydown', handleKeydown)
  window.removeEventListener('pointerup', handleStagePointerUp)
  window.removeEventListener('pointercancel', handleStagePointerCancel)
})
</script>

<template>
  <div
    class="reader"
    :class="{ 'is-compact': compact }"
    role="region"
    :aria-label="t('editor.review.reader.label')"
    data-testid="reader-preview"
  >
    <div ref="stageRef" class="reader-stage" @pointerdown="handleStagePointerDown">
      <div class="reader-viewport">
        <Transition :name="transitionName" mode="out-in">
          <div
            :key="currentSpread.index"
            class="book"
            :class="{
              'is-double': currentSpread.isDouble,
              'is-front': currentSpread.index === 0,
              'is-back': currentSpread.index === READING_SPREADS.length - 1,
            }"
          >
            <button
              v-for="pageId in visiblePages"
              :key="pageId"
              type="button"
              class="reader-page"
              :style="pageBoxStyle"
              :aria-label="t('editor.canvas.editPage', { page: pageName(pageId) })"
              :title="t('editor.canvas.editPage', { page: pageName(pageId) })"
              :data-testid="`reader-page-${pageId}`"
              @click="choosePage(pageId)"
            >
              <ZinePageRender :page-id="pageId" :width="pageWidth" />
              <span class="page-edit-badge" aria-hidden="true">
                {{ t('editor.review.reader.editBadge') }}
              </span>
            </button>

            <span v-if="currentSpread.isDouble" class="spine-gutter" aria-hidden="true" />
          </div>
        </Transition>
      </div>
    </div>

    <div class="reader-footer">
      <div class="reader-meta" aria-live="polite">
        <strong class="reader-spread-title">{{ currentSpread.fullLabel }}</strong>
        <span class="reader-spread-position">
          {{
            t('editor.review.reader.position', {
              current: currentSpread.index + 1,
              total: READING_SPREADS.length,
            })
          }}
        </span>
      </div>

      <div class="reader-controls">
        <button
          type="button"
          class="reader-arrow"
          :aria-label="t('editor.review.reader.previousSpread')"
          :disabled="!canGoPrevious"
          @click="goPrevious"
        >
          <Icon name="i-lucide-chevron-left" aria-hidden="true" />
        </button>

        <div
          class="ed-segment reader-steps"
          role="group"
          :aria-label="t('editor.review.reader.spreadsLabel')"
        >
          <button
            v-for="spread in spreads"
            :key="spread.index"
            type="button"
            class="ed-segment-item"
            :class="{ 'is-active': spread.index === spreadIndex }"
            :aria-pressed="spread.index === spreadIndex"
            :aria-label="spread.fullLabel"
            @click="goToSpread(spread.index)"
          >
            {{ spread.shortLabel }}
          </button>
        </div>

        <button
          type="button"
          class="reader-arrow"
          :aria-label="t('editor.review.reader.nextSpread')"
          :disabled="!canGoNext"
          @click="goNext"
        >
          <Icon name="i-lucide-chevron-right" aria-hidden="true" />
        </button>
      </div>

      <div v-if="!compact" class="reader-hints">
        <p class="reader-hint">
          <kbd class="ed-key">←</kbd>
          <kbd class="ed-key">→</kbd>
          <span>{{ t('editor.review.reader.turnHint') }}</span>
        </p>
        <p class="reader-hint">{{ t('editor.review.reader.clickHint') }}</p>
      </div>
    </div>
  </div>
</template>

<style scoped>
.reader {
  display: flex;
  width: 100%;
  height: 100%;
  min-width: 0;
  min-height: 0;
  flex-direction: column;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
}

.reader.is-compact {
  height: auto;
  gap: 14px;
}

.reader-stage {
  display: flex;
  width: 100%;
  min-width: 0;
  min-height: 0;
  flex: 1;
  align-items: center;
  justify-content: center;
  padding: 6px 10px 12px 6px;
  touch-action: pan-y;
}

.reader.is-compact .reader-stage {
  flex: none;
  padding: 4px 10px 10px 4px;
}

.reader-viewport {
  display: flex;
  align-items: center;
  justify-content: center;
  perspective: 1400px;
}

.book {
  position: relative;
  display: flex;
  background: #ffffff;
  box-shadow:
    0 24px 60px rgb(7 18 15 / 44%),
    0 2px 6px rgb(7 18 15 / 22%);
  transform-style: preserve-3d;
}

.reader.is-compact .book {
  box-shadow:
    0 14px 32px rgb(7 18 15 / 38%),
    0 2px 6px rgb(7 18 15 / 20%);
}

.reader-page {
  position: relative;
  display: block;
  flex: none;
  padding: 0;
  overflow: hidden;
  border: 0;
  background: #fff;
  text-align: left;
}

.book.is-front .reader-page::before {
  position: absolute;
  inset: 0 auto 0 0;
  z-index: 1;
  width: 10px;
  background: linear-gradient(to right, rgb(11 10 9 / 22%), transparent);
  content: '';
  pointer-events: none;
}

.book.is-back .reader-page::before {
  position: absolute;
  inset: 0 0 0 auto;
  z-index: 1;
  width: 10px;
  background: linear-gradient(to left, rgb(11 10 9 / 22%), transparent);
  content: '';
  pointer-events: none;
}

.reader-page::after {
  position: absolute;
  inset: 0;
  z-index: 3;
  box-shadow: inset 0 0 0 0 transparent;
  content: '';
  pointer-events: none;
  transition: box-shadow 160ms ease;
}

.reader-page:hover::after {
  box-shadow: inset 0 0 0 2px var(--mc-accent);
}

.reader-page:focus-visible {
  outline: 0;
}

.reader-page:focus-visible::after {
  box-shadow:
    inset 0 0 0 2px var(--mc-accent),
    inset 0 0 0 3px var(--mc-ink);
}

.page-edit-badge {
  position: absolute;
  right: 8px;
  bottom: 8px;
  z-index: 4;
  padding: 4px 8px;
  border-radius: 4px;
  background: var(--mc-accent);
  color: #ffffff;
  font-family: var(--mc-font-mono);
  font-size: 11px;
  font-weight: 600;
  line-height: 13px;
  opacity: 0;
  pointer-events: none;
  transform: translateY(3px);
  transition:
    opacity 160ms ease,
    transform 160ms ease;
}

.reader-page:hover .page-edit-badge,
.reader-page:focus-visible .page-edit-badge {
  opacity: 1;
  transform: translateY(0);
}

.spine-gutter {
  position: absolute;
  top: 0;
  bottom: 0;
  left: 50%;
  z-index: 2;
  width: 28px;
  background: linear-gradient(
    to right,
    transparent 0%,
    rgb(11 10 9 / 8%) 34%,
    rgb(11 10 9 / 22%) 49%,
    rgb(11 10 9 / 30%) 50%,
    rgb(11 10 9 / 12%) 54%,
    rgb(11 10 9 / 5%) 68%,
    transparent 100%
  );
  pointer-events: none;
  transform: translateX(-50%);
}

/* Page-turn transitions */

.flip-forward-leave-active,
.flip-backward-leave-active {
  transition:
    transform 130ms ease-in,
    opacity 130ms ease-in;
}

.flip-forward-enter-active,
.flip-backward-enter-active {
  transition:
    transform 190ms cubic-bezier(0.22, 1, 0.36, 1),
    opacity 190ms ease-out;
}

.flip-forward-leave-to {
  opacity: 0;
  transform: translateX(-14px) rotateY(-10deg) scale(0.985);
}

.flip-forward-enter-from {
  opacity: 0;
  transform: translateX(18px) rotateY(10deg) scale(0.985);
}

.flip-backward-leave-to {
  opacity: 0;
  transform: translateX(14px) rotateY(10deg) scale(0.985);
}

.flip-backward-enter-from {
  opacity: 0;
  transform: translateX(-18px) rotateY(-10deg) scale(0.985);
}

/* Footer controls */

.reader-footer {
  display: flex;
  width: 100%;
  flex: none;
  flex-direction: column;
  align-items: center;
  gap: 10px;
}

.reader-meta {
  display: flex;
  align-items: baseline;
  gap: 10px;
  font-size: 13px;
  line-height: 16px;
}

.reader-spread-title {
  color: var(--mc-mat-text);
  font-weight: 700;
}

.reader-spread-position {
  color: var(--mc-mat-muted);
  font-family: var(--mc-font-mono);
  font-size: 11.5px;
  line-height: 14px;
}

.reader-controls {
  display: flex;
  width: 100%;
  max-width: 460px;
  align-items: center;
  justify-content: center;
  gap: 8px;
}

.reader-arrow {
  display: grid;
  flex: none;
  width: 34px;
  height: 34px;
  place-items: center;
  border: 1px solid var(--mc-mat-line);
  border-radius: 4px;
  background: rgb(19 43 37 / 36%);
  color: var(--mc-mat-text);
  transition:
    border-color 160ms ease,
    background 160ms ease;
}

.reader-arrow:hover:not(:disabled) {
  border-color: var(--mc-mat-text);
  background: rgb(234 241 237 / 10%);
}

.reader-arrow:disabled {
  opacity: 0.38;
}

.reader-arrow .iconify {
  width: 16px;
  height: 16px;
}

.reader-steps {
  min-width: 0;
  flex: 1;
}

.reader-steps .ed-segment-item {
  display: block;
  min-width: 0;
  padding: 6px 6px;
  overflow: hidden;
  text-align: center;
  text-overflow: ellipsis;
}

.reader-hints {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: center;
  gap: 18px;
  min-height: 22px;
}

.reader-hint {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  margin: 0;
  color: var(--mc-mat-muted);
  font-size: 12px;
  line-height: 16px;
}

.reader.is-compact .reader-controls {
  gap: 6px;
}

.reader.is-compact .reader-arrow {
  width: 36px;
  height: 36px;
}

.reader.is-compact .reader-steps .ed-segment-item {
  padding: 7px 4px;
  font-size: 12px;
}

@media (max-width: 380px) {
  .reader.is-compact .reader-steps .ed-segment-item {
    padding: 7px 2px;
    font-size: 11px;
  }
}

@media (prefers-reduced-motion: reduce) {
  .flip-forward-leave-active,
  .flip-forward-enter-active,
  .flip-backward-leave-active,
  .flip-backward-enter-active,
  .reader-page::after,
  .page-edit-badge,
  .reader-arrow {
    transition-duration: 0ms !important;
  }

  .flip-forward-leave-to,
  .flip-forward-enter-from,
  .flip-backward-leave-to,
  .flip-backward-enter-from {
    transform: none !important;
  }
}
</style>
