<script setup lang="ts">
import { computed, useId } from 'vue'
import { useI18n } from '~/composables/use_i18n'
import { PAGE_COLOR_OPTIONS, PAGE_IDS, PAGE_TEXTURES, type PageTexture } from '~/types/zine'
import { useZineStore } from '~/composables/use_zine_store'
import { PAPER_COLOR_NAMES } from '~/utils/page_background'
import ColorPicker from '~/components/zine/color_picker.vue'
import Icon from '~/components/ui/icon.vue'

// Direct 1-click page background color & paper texture controls shown above the layout
// catalog when nothing is selected on the canvas.
const { t } = useI18n()
const { state, currentPageStyle, setPageStyle, applyPageStyleToAll } = useZineStore()

const id = useId()
const titleId = `${id}-title`

const paperColorLabels = computed<Record<string, string>>(() =>
  Object.fromEntries(
    PAGE_COLOR_OPTIONS.map((hex) => [hex, t(`editor.page.colors.${PAPER_COLOR_NAMES[hex]}`)])
  )
)

const allPagesMatchCurrent = computed(() => {
  const active = currentPageStyle.value
  const activeColor = active.backgroundColor.toLowerCase()

  return PAGE_IDS.every((pageId) => {
    const style = state.value.pageStyles[pageId]
    return style.backgroundColor.toLowerCase() === activeColor && style.texture === active.texture
  })
})

function setBackgroundColor(backgroundColor: string) {
  setPageStyle(state.value.selectedPageId, { backgroundColor })
}

function setTexture(texture: PageTexture) {
  setPageStyle(state.value.selectedPageId, { texture })
}

function applyToAllPages() {
  applyPageStyleToAll(currentPageStyle.value)
}
</script>

<template>
  <section class="page-bg" :aria-labelledby="titleId">
    <h2 :id="titleId" class="ed-display">
      {{ t('editor.page.title') }}
    </h2>

    <ColorPicker
      stacked
      :label="t('editor.page.color')"
      :group-label="t('editor.page.colorLabel')"
      :presets="PAGE_COLOR_OPTIONS"
      :preset-labels="paperColorLabels"
      :model-value="currentPageStyle.backgroundColor"
      @update:model-value="setBackgroundColor"
    />

    <div class="field-group">
      <span class="field-label">{{ t('editor.page.texture') }}</span>
      <div class="switch" role="radiogroup" :aria-label="t('editor.page.textureLabel')">
        <label
          v-for="texture in PAGE_TEXTURES"
          :key="texture"
          class="switch-item is-text"
          :class="{ 'is-active': currentPageStyle.texture === texture }"
          :title="t(`editor.page.textures.${texture}`)"
        >
          <input
            type="radio"
            class="sr-only"
            :name="`${id}-texture`"
            :aria-label="t(`editor.page.textures.${texture}`)"
            :checked="currentPageStyle.texture === texture"
            @change="setTexture(texture)"
          />
          <span>{{ t(`editor.page.textures.${texture}`) }}</span>
        </label>
      </div>
    </div>

    <button
      type="button"
      class="ed-btn-line apply-all"
      :disabled="allPagesMatchCurrent"
      @click="applyToAllPages"
    >
      <Icon name="i-lucide-copy-check" aria-hidden="true" />
      {{ t('editor.page.applyToAll') }}
    </button>
  </section>
</template>

<style scoped>
.page-bg {
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding-bottom: 16px;
  border-bottom: 1px solid var(--ed-hairline);
}

.field-group {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.field-label {
  color: var(--ed-label);
  font-size: 13px;
  font-weight: 700;
}

.switch {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  height: 36px;
  border: 1px solid var(--ed-hairline);
  background: #fff;
}

.switch-item {
  position: relative;
  display: grid;
  place-items: center;
  border: 0;
  background: transparent;
  color: var(--ink-dark);
  cursor: pointer;
  transition:
    background 180ms ease,
    color 180ms ease;
}

.switch-item:has(:focus-visible) {
  outline: 2px solid var(--ed-focus);
  outline-offset: 2px;
}

.switch-item:hover:not(.is-active) {
  background: rgb(11 10 9 / 8%);
}

.switch-item.is-active {
  background: var(--ink-dark);
  color: var(--ink);
}

.switch-item.is-text {
  padding: 0 3px;
  font-size: 11.5px;
  font-weight: 600;
  line-height: 1;
  white-space: nowrap;
}

.apply-all {
  width: 100%;
  padding: 8px 10px;
}

.apply-all:disabled {
  opacity: 0.4;
}
</style>
