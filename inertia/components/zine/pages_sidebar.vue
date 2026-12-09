<script setup lang="ts">
import { useI18n } from '~/composables/use_i18n'
import type { PageId } from '~/types/zine'
import { READING_SPREADS } from '~/utils/zine_layout'
import { useZineStore } from '~/composables/use_zine_store'
import { useZineEditorView } from '~/composables/use_zine_editor_view'
import { useTrackedZinePageSelection } from '~/composables/use_tracked_zine_page_selection'
import { usePageTileDrop } from '~/composables/use_page_tile_drop'
import { useLayoutDragState } from '~/composables/use_page_layouts'
import { useZinePageLabels } from '~/composables/use_zine_page_labels'
import PageMini from '~/components/zine/page_mini.vue'
import SheetPreview from '~/components/zine/sheet_preview.vue'
import Icon from '~/components/ui/icon.vue'

const THUMB_WIDTH = 74

const emit = defineEmits<{ reset: [] }>()

const { t } = useI18n()
const { state } = useZineStore()
const { pageLabel, pageShortLabel } = useZinePageLabels()
const { mode, sidebarView, dropTargetPageIds } = useZineEditorView()
const { selectTrackedPage } = useTrackedZinePageSelection()
const { onTileDragOver, onTileDragLeave, onTileDrop } = usePageTileDrop()
const { layoutDropPageId } = useLayoutDragState()

// In review nothing is being edited, so no page is marked as current.
function isActive(pageId: PageId | null) {
  return pageId !== null && mode.value === 'design' && state.value.selectedPageId === pageId
}

// Where dragged photos would go, or the page under a dragged layout.
function isDropTarget(pageId: PageId) {
  return dropTargetPageIds.value.includes(pageId) || layoutDropPageId.value === pageId
}

function choosePage(pageId: PageId) {
  if (mode.value === 'review') {
    mode.value = 'design'
    selectTrackedPage(pageId, { input_method: 'review_thumbnail' })
    return
  }

  selectTrackedPage(pageId, { compact: false, input_method: 'page_selector' })
}

// The sheet selects the page itself; in review, a selected page is opened for editing.
function leaveReview() {
  if (mode.value === 'review') mode.value = 'design'
}
</script>

<template>
  <aside class="sidebar ed-scroll" :aria-label="t('editor.sidebar.label')">
    <div class="head">
      <h2 class="ed-display">
        {{ t('editor.sidebar.title') }}
      </h2>
      <button
        type="button"
        class="reset"
        :aria-label="t('editor.sidebar.reset')"
        :title="t('editor.sidebar.reset')"
        @click="emit('reset')"
      >
        <Icon name="i-lucide-refresh-cw" aria-hidden="true" />
      </button>
    </div>

    <div class="ed-segment" role="group" :aria-label="t('editor.sidebar.orderLabel')">
      <button
        type="button"
        class="ed-segment-item"
        :class="{ 'is-active': sidebarView === 'reading' }"
        :aria-pressed="sidebarView === 'reading'"
        @click="sidebarView = 'reading'"
      >
        {{ t('editor.sidebar.reading') }}
      </button>
      <button
        type="button"
        class="ed-segment-item"
        :class="{ 'is-active': sidebarView === 'sheet' }"
        :aria-pressed="sidebarView === 'sheet'"
        @click="sidebarView = 'sheet'"
      >
        {{ t('editor.sidebar.sheet') }}
      </button>
    </div>

    <div v-if="sidebarView === 'reading'" class="spreads">
      <div
        v-for="(spread, index) in READING_SPREADS"
        :key="index"
        class="spread"
        :class="{ 'is-active': spread.some(isActive) }"
      >
        <template v-for="(pageId, side) in spread" :key="side">
          <button
            v-if="pageId"
            type="button"
            class="thumb"
            :class="{
              'is-active': isActive(pageId),
              'is-target': isDropTarget(pageId),
            }"
            :aria-label="pageLabel(pageId)"
            :aria-current="isActive(pageId) ? 'page' : undefined"
            :data-testid="`page-tile-${pageId}`"
            @click="choosePage(pageId)"
            @dragover="onTileDragOver($event, pageId)"
            @dragleave="onTileDragLeave($event, pageId)"
            @drop="onTileDrop($event, pageId)"
          >
            <span class="thumb-page">
              <PageMini
                :page-id="pageId"
                :width="THUMB_WIDTH"
                :active="isActive(pageId)"
                :drop-target="isDropTarget(pageId)"
                captions
              />
            </span>
            <span class="thumb-label">{{ pageShortLabel(pageId) }}</span>
          </button>
          <span v-else class="no-page" aria-hidden="true" />
        </template>
      </div>
    </div>

    <div v-else class="sheet">
      <SheetPreview @select="leaveReview" />
    </div>
  </aside>
</template>

<style scoped>
.sidebar {
  display: flex;
  flex-direction: column;
  gap: 14px;
  min-height: 0;
  padding: 18px 16px;
  overflow-y: auto;
  border-right: 1px solid var(--mc-line);
  background: var(--mc-bg);
}

.head {
  display: flex;
  flex: none;
  align-items: center;
  justify-content: space-between;
  color: var(--mc-ink);
}

.reset {
  display: grid;
  width: 28px;
  height: 28px;
  place-items: center;
  border: 0;
  border-radius: 4px;
  background: transparent;
  color: var(--mc-muted);
  transition:
    background 160ms ease,
    color 160ms ease;
}

.reset:hover {
  background: var(--mc-surface);
  color: var(--mc-ink);
}

.reset .iconify {
  width: 15px;
  height: 15px;
}

.ed-segment {
  flex: none;
}

.spreads {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.spread {
  display: flex;
  justify-content: center;
  gap: 2px;
  padding: 6px;
  border-radius: 6px;
  transition: background 160ms ease;
}

.spread.is-active {
  background: var(--mc-surface);
}

.thumb {
  display: flex;
  width: 74px;
  flex-direction: column;
  align-items: center;
  gap: 5px;
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--mc-muted);
  font-family: var(--mc-font-mono);
  font-size: 11px;
  font-weight: 500;
  line-height: 14px;
}

.thumb-page {
  display: block;
  width: 74px;
  height: 105px;
}

.thumb:hover .thumb-label {
  color: var(--mc-ink);
}

.thumb.is-active .thumb-label {
  color: var(--mc-ink);
  font-weight: 600;
}

.thumb.is-target .thumb-label {
  color: var(--mc-accent);
  font-weight: 600;
}

.no-page {
  width: 74px;
  height: 105px;
}

.sheet {
  padding: 2px 0;
}
</style>
