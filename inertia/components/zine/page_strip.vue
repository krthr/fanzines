<script setup lang="ts">
import { computed } from 'vue'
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

// The mobile page navigator: the same reading spreads as the sidebar, in one row.
const MINI_WIDTH = 34

const { t } = useI18n()
const { state } = useZineStore()
const { pageLabel, pageShortLabel } = useZinePageLabels()
const { mode, dropTargetPageIds } = useZineEditorView()
const { selectTrackedPage } = useTrackedZinePageSelection()
const { onTileDragOver, onTileDragLeave, onTileDrop } = usePageTileDrop()
const { layoutDropPageId } = useLayoutDragState()

const groups = computed(() =>
  READING_SPREADS.map((spread) => {
    const pageIds = spread.filter((pageId): pageId is PageId => pageId !== null)

    return {
      pageIds,
      label: pageIds.map(pageShortLabel).join(' · '),
    }
  })
)

function isActive(pageId: PageId) {
  return mode.value === 'design' && state.value.selectedPageId === pageId
}

function choosePage(pageId: PageId) {
  if (mode.value === 'review') {
    mode.value = 'design'
    selectTrackedPage(pageId, { compact: true, input_method: 'review_thumbnail' })
    return
  }

  selectTrackedPage(pageId, { compact: true, input_method: 'page_selector_compact' })
}
</script>

<template>
  <nav class="strip" :aria-label="t('editor.sidebar.label')">
    <div
      v-for="group in groups"
      :key="group.pageIds.join()"
      class="group"
      :class="{ 'is-active': group.pageIds.some(isActive) }"
    >
      <div class="pages">
        <button
          v-for="pageId in group.pageIds"
          :key="pageId"
          type="button"
          class="page"
          :aria-label="pageLabel(pageId)"
          :aria-current="isActive(pageId) ? 'page' : undefined"
          :data-testid="`page-tile-${pageId}`"
          @click="choosePage(pageId)"
          @dragover="onTileDragOver($event, pageId)"
          @dragleave="onTileDragLeave($event, pageId)"
          @drop="onTileDrop($event, pageId)"
        >
          <PageMini
            :page-id="pageId"
            :width="MINI_WIDTH"
            :active="isActive(pageId)"
            :drop-target="dropTargetPageIds.includes(pageId) || layoutDropPageId === pageId"
          />
        </button>
      </div>
      <span class="label" aria-hidden="true">{{ group.label }}</span>
    </div>
  </nav>
</template>

<style scoped>
.strip {
  --mini-empty-opacity: 0.72;
  display: flex;
  flex: none;
  align-items: flex-end;
  gap: 12px;
  padding: 9px 12px calc(14px + env(safe-area-inset-bottom, 0px));
  overflow-x: auto;
  border-top: 1px solid var(--mc-line);
  background: var(--mc-bg);
  scrollbar-width: none;
}

/* Centred when it fits; on the narrowest phones it scrolls from the first page. */
.group:first-child {
  margin-left: auto;
}

.group:last-child {
  margin-right: auto;
}

.group {
  display: flex;
  flex: none;
  flex-direction: column;
  align-items: center;
  gap: 5px;
  color: var(--mc-muted);
  font-family: var(--mc-font-mono);
  font-size: 11px;
  font-weight: 500;
  line-height: 14px;
}

.group.is-active {
  color: var(--mc-ink);
  font-weight: 600;
}

.pages {
  display: flex;
  gap: 2px;
}

.page {
  width: 34px;
  height: 48px;
  padding: 0;
  border: 0;
  background: transparent;
}

.label {
  white-space: nowrap;
}
</style>
