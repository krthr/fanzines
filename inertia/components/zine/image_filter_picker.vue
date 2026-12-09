<script setup lang="ts">
import { computed, useId } from 'vue'
import { useI18n } from '~/composables/use_i18n'
import {
  DEFAULT_RISOGRAPH_COLOR,
  IMAGE_FILTERS,
  RISOGRAPH_COLORS,
  type ImageFilter,
} from '~/types/zine'
import { RISOGRAPH_COLOR_NAMES } from '~/utils/image_filters'
import ColorPicker from '~/components/zine/color_picker.vue'

export type ImageFilterPatch = {
  filter?: ImageFilter
  risographColor?: string
}

const props = defineProps<{
  filter?: ImageFilter
  risographColor?: string
}>()

const emit = defineEmits<{
  update: [patch: ImageFilterPatch]
}>()

const { t } = useI18n()
const groupId = useId()

const activeFilter = computed<ImageFilter>(() => props.filter ?? 'none')

const risographColorLabels = computed<Record<string, string>>(() =>
  Object.fromEntries(
    RISOGRAPH_COLORS.map((hex) => [
      hex,
      t(`editor.inspector.risographColors.${RISOGRAPH_COLOR_NAMES[hex]}`),
    ])
  )
)

function selectFilter(filter: ImageFilter) {
  if (filter === 'none') {
    emit('update', { filter: undefined })
    return
  }

  if (filter === 'risograph') {
    emit('update', {
      filter,
      risographColor: props.risographColor ?? DEFAULT_RISOGRAPH_COLOR,
    })
    return
  }

  emit('update', { filter })
}
</script>

<template>
  <div class="group">
    <h3 class="group-label">
      {{ t('editor.inspector.filter') }}
    </h3>
    <div class="filter-grid" role="radiogroup" :aria-label="t('editor.inspector.filterLabel')">
      <label
        v-for="item in IMAGE_FILTERS"
        :key="item"
        class="filter-item"
        :class="[`is-filter-${item}`, { 'is-active': activeFilter === item }]"
        :title="t(`editor.inspector.filters.${item}`)"
      >
        <input
          type="radio"
          class="sr-only"
          :name="`${groupId}-filter`"
          :aria-label="t(`editor.inspector.filters.${item}`)"
          :checked="activeFilter === item"
          @change="selectFilter(item)"
        />
        <span>{{ t(`editor.inspector.filters.${item}`) }}</span>
      </label>
    </div>

    <ColorPicker
      v-if="filter === 'risograph'"
      stacked
      :label="t('editor.inspector.risographInk')"
      :group-label="t('editor.inspector.risographInkLabel')"
      :presets="RISOGRAPH_COLORS"
      :preset-labels="risographColorLabels"
      :model-value="risographColor ?? DEFAULT_RISOGRAPH_COLOR"
      @update:model-value="emit('update', { risographColor: $event })"
    />
  </div>
</template>

<style scoped>
.group {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.group-label {
  margin: 0;
  color: var(--mc-muted);
  font-size: 12px;
  font-weight: 600;
  line-height: 16px;
}

/* Image filters: two balanced rows so every locale fits without truncation. */

.filter-grid {
  display: grid;
  grid-template-columns: repeat(12, minmax(0, 1fr));
  gap: 2px;
  padding: 2px;
  border: 1px solid var(--mc-line);
  border-radius: 6px;
  background: var(--mc-surface);
}

.filter-item {
  position: relative;
  display: grid;
  height: 32px;
  padding: 0 6px;
  place-items: center;
  border: 0;
  border-radius: 4px;
  background: transparent;
  color: var(--mc-ink);
  cursor: pointer;
  font-size: 12px;
  font-weight: 600;
  line-height: 1;
  white-space: nowrap;
  transition:
    background 160ms ease,
    color 160ms ease;
}

.filter-item:hover:not(.is-active) {
  background: rgb(21 23 22 / 6%);
}

.filter-item.is-active {
  background: var(--mc-ink);
  color: var(--mc-bg);
}

.filter-item:has(:focus-visible) {
  z-index: 1;
  outline: 2px solid var(--ed-focus);
  outline-offset: 2px;
}

.filter-item.is-filter-none {
  grid-column: span 4;
}

.filter-item.is-filter-bw {
  grid-column: span 3;
}

.filter-item.is-filter-high-contrast {
  grid-column: span 5;
}

.filter-item.is-filter-halftone,
.filter-item.is-filter-risograph {
  grid-column: span 6;
}
</style>
