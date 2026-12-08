<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from '~/composables/use_i18n'
import { PAGE_IDS } from '~/types/zine'
import type { DigitalPdfLayout } from '~/utils/zine_layout'
import { useZineStore } from '~/composables/use_zine_store'
import { useZineEditorView } from '~/composables/use_zine_editor_view'
import { useZineExport } from '~/composables/use_zine_export'
import ZineToggle from '~/components/zine/zine_toggle.vue'
import Icon from '~/components/ui/icon.vue'

// The right panel in review: print readiness, A4 print options, and reading-order digital PDF export.
const emit = defineEmits<{
  'export-digital': [layout: DigitalPdfLayout]
}>()

const { t } = useI18n()
const { state } = useZineStore()
const { filledPageIds, digitalLayout } = useZineEditorView()
const { isExporting, activeExportFormat, exportError } = useZineExport()

const allFilled = computed(() => filledPageIds.value.length === PAGE_IDS.length)
const isExportingDigital = computed(
  () =>
    activeExportFormat.value === 'digital_pages' || activeExportFormat.value === 'digital_spreads'
)
</script>

<template>
  <section class="review">
    <div class="block">
      <h2 class="ed-display">
        {{ t('editor.review.title') }}
      </h2>
      <ul class="checks">
        <li class="check" :class="{ 'is-pending': !allFilled }">
          <Icon
            :name="allFilled ? 'i-lucide-circle-check' : 'i-lucide-circle-dashed'"
            aria-hidden="true"
          />
          {{ t('editor.review.filled', { filled: filledPageIds.length, total: PAGE_IDS.length }) }}
        </li>
        <li class="check">
          <Icon name="i-lucide-circle-check" aria-hidden="true" />
          {{ t('editor.review.order') }}
        </li>
      </ul>
    </div>

    <hr class="divider" />

    <div class="block is-options">
      <h2 class="ed-display">
        {{ t('editor.review.options') }}
      </h2>
      <div class="option">
        <ZineToggle v-model="state.exportGuides">
          {{ t('editor.review.guides') }}
        </ZineToggle>
        <p>{{ t('editor.review.guidesHelp') }}</p>
      </div>
      <div class="option">
        <ZineToggle v-model="state.exportSafeMargins">
          {{ t('editor.review.safeMargin') }}
        </ZineToggle>
        <p>{{ t('editor.review.safeMarginHelp') }}</p>
      </div>
    </div>

    <hr class="divider" />

    <div class="block is-digital">
      <h2 class="ed-display">
        {{ t('editor.review.digital.title') }}
      </h2>
      <p class="digital-help">
        {{ t('editor.review.digital.help') }}
      </p>

      <div class="layout-switch" role="group" :aria-label="t('editor.review.digital.layoutLabel')">
        <button
          type="button"
          class="layout-option"
          :class="{ 'is-active': digitalLayout === 'pages' }"
          :aria-pressed="digitalLayout === 'pages'"
          :disabled="isExporting"
          @click="digitalLayout = 'pages'"
        >
          <Icon name="i-lucide-file" aria-hidden="true" />
          <span>{{ t('editor.review.digital.pages') }}</span>
        </button>
        <button
          type="button"
          class="layout-option"
          :class="{ 'is-active': digitalLayout === 'spreads' }"
          :aria-pressed="digitalLayout === 'spreads'"
          :disabled="isExporting"
          @click="digitalLayout = 'spreads'"
        >
          <Icon name="i-lucide-book-open" aria-hidden="true" />
          <span>{{ t('editor.review.digital.spreads') }}</span>
        </button>
      </div>

      <button
        type="button"
        class="ed-btn-line digital-download"
        :class="{ 'is-loading': isExportingDigital }"
        :disabled="isExporting"
        @click="emit('export-digital', digitalLayout)"
      >
        <Icon
          :name="isExportingDigital ? 'i-lucide-loader-circle' : 'i-lucide-download'"
          :class="{ 'is-spinning': isExportingDigital }"
          aria-hidden="true"
        />
        {{ t('editor.review.digital.download') }}
      </button>
    </div>

    <p v-if="exportError" class="error" role="alert">
      <Icon name="i-lucide-triangle-alert" aria-hidden="true" />
      {{ exportError }}
    </p>
  </section>
</template>

<style scoped>
.review {
  display: flex;
  flex-direction: column;
  gap: 24px;
  color: var(--ink-dark);
}

.block {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.block.is-options {
  gap: 14px;
}

.block.is-digital {
  gap: 12px;
}

.checks {
  display: flex;
  flex-direction: column;
  gap: 10px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.check {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 10px;
  font-size: 14px;
  font-weight: 600;
  line-height: 18px;
}

.check .iconify {
  flex: none;
  width: 16px;
  height: 16px;
  color: #2e7d4f;
}

.check.is-pending .iconify {
  color: var(--text-dark);
}

.divider {
  height: 1px;
  margin: 0;
  border: 0;
  background: rgb(11 10 9 / 15%);
}

.option {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.option p,
.digital-help {
  margin: 0;
  color: var(--text-dark);
  font-size: 13px;
  line-height: 1.4;
}

.layout-switch {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  height: 36px;
  border: 1px solid var(--ed-hairline);
  background: #fff;
}

.layout-option {
  display: inline-flex;
  min-width: 0;
  align-items: center;
  justify-content: center;
  gap: 6px;
  padding: 0 8px;
  border: 0;
  background: transparent;
  color: var(--ink-dark);
  font-size: 13px;
  font-weight: 600;
  line-height: 16px;
  white-space: nowrap;
  transition:
    background 180ms ease,
    color 180ms ease;
}

.layout-option:hover:not(:disabled):not(.is-active) {
  background: rgb(11 10 9 / 8%);
}

.layout-option.is-active {
  background: var(--ink-dark);
  color: var(--ink);
}

.layout-option:disabled {
  opacity: 0.55;
}

.layout-option .iconify {
  flex: none;
  width: 14px;
  height: 14px;
}

.digital-download {
  width: 100%;
  padding: 10px 12px;
}

.digital-download.is-loading {
  background: var(--ink-dark);
  color: var(--ink);
  opacity: 0.85;
  transition: none;
}

.digital-download:disabled:not(.is-loading) {
  opacity: 0.45;
}

.is-spinning {
  animation: review-spin 900ms linear infinite;
}

@keyframes review-spin {
  to {
    transform: rotate(360deg);
  }
}

.error {
  display: flex;
  gap: 10px;
  margin: 0;
  padding: 12px;
  border: 1px solid var(--orange-deep);
  background: #f6ddd2;
  color: var(--ink-dark);
  font-size: 13px;
  line-height: 1.4;
}

.error .iconify {
  flex: none;
  width: 16px;
  height: 16px;
  margin-top: 1px;
  color: var(--orange-deep);
}
</style>
