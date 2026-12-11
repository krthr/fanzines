<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from '~/composables/use_i18n'
import { PAGE_IDS } from '~/types/zine'
import { useZineStore } from '~/composables/use_zine_store'
import { useZineEditorView } from '~/composables/use_zine_editor_view'
import { useZineExport } from '~/composables/use_zine_export'
import { useFanzineFile } from '~/composables/use_fanzine_file'
import { SOCIAL_CAROUSEL_BACKDROPS } from '~/utils/export_social'
import type { SocialCarouselBackdrop } from '~/utils/zine_layout'
import ZineToggle from '~/components/zine/zine_toggle.vue'
import Icon from '~/components/ui/icon.vue'

// The right panel in review: readiness checks, export format selector, format-specific options,
// and (on desktop) the pinned primary download action.
const props = withDefaults(
  defineProps<{
    showDownload?: boolean
  }>(),
  {
    showDownload: false,
  }
)

const emit = defineEmits<{
  download: []
}>()

const { t } = useI18n()
const { state } = useZineStore()
const { filledPageIds, exportMode, digitalLayout, socialAspect, socialBackdrop, selectExportMode } =
  useZineEditorView()
const { isExporting, exportError } = useZineExport()
const { isExportingFile, exportFanzine } = useFanzineFile()

const BACKDROP_OPTIONS: ReadonlyArray<{ id: SocialCarouselBackdrop; color: string }> = [
  { id: 'studio', color: SOCIAL_CAROUSEL_BACKDROPS.studio },
  { id: 'paper', color: SOCIAL_CAROUSEL_BACKDROPS.paper },
  { id: 'white', color: SOCIAL_CAROUSEL_BACKDROPS.white },
]

const allFilled = computed(() => filledPageIds.value.length === PAGE_IDS.length)
const orderCheckLabel = computed(() =>
  exportMode.value === 'print' ? t('editor.review.order') : t('editor.review.readingOrder')
)
const digitalLayoutHelp = computed(() =>
  digitalLayout.value === 'spreads'
    ? t('editor.review.digital.spreadsHelp')
    : t('editor.review.digital.pagesHelp')
)
const socialAspectHelp = computed(() => {
  if (socialAspect.value === '1:1') return t('editor.review.social.squareHelp')
  if (socialAspect.value === '9:16') return t('editor.review.social.storyHelp')
  return t('editor.review.social.portraitHelp')
})
const downloadLabel = computed(() => {
  if (exportMode.value === 'social') return t('editor.review.downloadZip')
  if (exportMode.value === 'digital') return t('editor.topbar.downloadDigital')
  return t('editor.topbar.download')
})
</script>

<template>
  <section class="review" data-testid="review-panel">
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
          {{ orderCheckLabel }}
        </li>
      </ul>
    </div>

    <hr class="divider" />

    <div class="block is-format">
      <h2 class="ed-display">
        {{ t('editor.review.formatTitle') }}
      </h2>
      <div class="formats" role="radiogroup" :aria-label="t('editor.review.formatLabel')">
        <button
          type="button"
          role="radio"
          class="format-card"
          :class="{ 'is-active': exportMode === 'print' }"
          :aria-checked="exportMode === 'print'"
          aria-labelledby="review-format-print-name"
          aria-describedby="review-format-print-desc"
          :disabled="isExporting"
          @click="selectExportMode('print')"
        >
          <Icon name="i-lucide-printer" class="format-icon" aria-hidden="true" />
          <span class="format-copy">
            <span id="review-format-print-name" class="format-name">
              {{ t('editor.review.printFormatTitle') }}
            </span>
            <span id="review-format-print-desc" class="format-desc">
              {{ t('editor.review.printFormatHelp') }}
            </span>
          </span>
        </button>

        <button
          type="button"
          role="radio"
          class="format-card"
          :class="{ 'is-active': exportMode === 'digital' }"
          :aria-checked="exportMode === 'digital'"
          aria-labelledby="review-format-digital-name"
          aria-describedby="review-format-digital-desc"
          :disabled="isExporting"
          @click="selectExportMode('digital')"
        >
          <Icon name="i-lucide-book-open" class="format-icon" aria-hidden="true" />
          <span class="format-copy">
            <span id="review-format-digital-name" class="format-name">
              {{ t('editor.review.digital.title') }}
            </span>
            <span id="review-format-digital-desc" class="format-desc">
              {{ t('editor.review.digital.help') }}
            </span>
          </span>
        </button>

        <button
          type="button"
          role="radio"
          class="format-card"
          :class="{ 'is-active': exportMode === 'social' }"
          :aria-checked="exportMode === 'social'"
          aria-labelledby="review-format-social-name"
          aria-describedby="review-format-social-desc"
          :disabled="isExporting"
          @click="selectExportMode('social')"
        >
          <Icon name="i-lucide-images" class="format-icon" aria-hidden="true" />
          <span class="format-copy">
            <span id="review-format-social-name" class="format-name">
              {{ t('editor.review.social.title') }}
            </span>
            <span id="review-format-social-desc" class="format-desc">
              {{ t('editor.review.social.help') }}
            </span>
          </span>
        </button>
      </div>
    </div>

    <hr class="divider" />

    <div v-if="exportMode === 'print'" class="block is-options">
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

    <div v-else-if="exportMode === 'digital'" class="block is-digital">
      <h2 class="ed-display">
        {{ t('editor.review.digital.layoutLabel') }}
      </h2>

      <div
        class="ed-choice layout-switch"
        role="group"
        :aria-label="t('editor.review.digital.layoutLabel')"
      >
        <button
          type="button"
          class="ed-choice-item layout-option"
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
          class="ed-choice-item layout-option"
          :class="{ 'is-active': digitalLayout === 'spreads' }"
          :aria-pressed="digitalLayout === 'spreads'"
          :disabled="isExporting"
          @click="digitalLayout = 'spreads'"
        >
          <Icon name="i-lucide-book-open" aria-hidden="true" />
          <span>{{ t('editor.review.digital.spreads') }}</span>
        </button>
      </div>

      <p class="digital-help">
        {{ digitalLayoutHelp }}
      </p>
    </div>

    <div v-else class="block is-social">
      <div class="social-group">
        <h2 class="ed-display">
          {{ t('editor.review.social.aspectLabel') }}
        </h2>

        <div
          class="ed-choice layout-switch is-three"
          role="group"
          :aria-label="t('editor.review.social.aspectLabel')"
        >
          <button
            type="button"
            class="ed-choice-item layout-option"
            :class="{ 'is-active': socialAspect === '4:5' }"
            :aria-pressed="socialAspect === '4:5'"
            :disabled="isExporting"
            @click="socialAspect = '4:5'"
          >
            <Icon name="i-lucide-rectangle-vertical" aria-hidden="true" />
            <span>{{ t('editor.review.social.portrait') }}</span>
          </button>
          <button
            type="button"
            class="ed-choice-item layout-option"
            :class="{ 'is-active': socialAspect === '1:1' }"
            :aria-pressed="socialAspect === '1:1'"
            :disabled="isExporting"
            @click="socialAspect = '1:1'"
          >
            <Icon name="i-lucide-square" aria-hidden="true" />
            <span>{{ t('editor.review.social.square') }}</span>
          </button>
          <button
            type="button"
            class="ed-choice-item layout-option"
            :class="{ 'is-active': socialAspect === '9:16' }"
            :aria-pressed="socialAspect === '9:16'"
            :disabled="isExporting"
            @click="socialAspect = '9:16'"
          >
            <Icon name="i-lucide-smartphone" aria-hidden="true" />
            <span>{{ t('editor.review.social.story') }}</span>
          </button>
        </div>

        <p class="digital-help">
          {{ socialAspectHelp }}
        </p>
      </div>

      <div class="social-group">
        <h3 class="social-sublabel">
          {{ t('editor.review.social.backdropLabel') }}
        </h3>

        <div
          class="ed-choice layout-switch is-three"
          role="group"
          :aria-label="t('editor.review.social.backdropLabel')"
        >
          <button
            v-for="option in BACKDROP_OPTIONS"
            :key="option.id"
            type="button"
            class="ed-choice-item layout-option"
            :class="{ 'is-active': socialBackdrop === option.id }"
            :aria-pressed="socialBackdrop === option.id"
            :disabled="isExporting"
            @click="socialBackdrop = option.id"
          >
            <span
              class="backdrop-swatch"
              :style="{ background: option.color }"
              aria-hidden="true"
            />
            <span>{{ t(`editor.review.social.backdrops.${option.id}`) }}</span>
          </button>
        </div>
      </div>
    </div>

    <div class="review-footer">
      <p v-if="exportError" class="error" role="alert">
        <Icon name="i-lucide-triangle-alert" aria-hidden="true" />
        {{ exportError }}
      </p>

      <button
        v-if="props.showDownload"
        type="button"
        class="ed-btn-primary download-btn"
        :disabled="isExporting"
        @click="emit('download')"
      >
        {{ downloadLabel }}
        <Icon
          :name="isExporting ? 'i-lucide-loader-circle' : 'i-lucide-download'"
          :class="{ 'ed-spinning': isExporting }"
          aria-hidden="true"
        />
      </button>

      <button
        type="button"
        class="ed-btn-line save-file-btn"
        :disabled="isExportingFile"
        @click="exportFanzine('review_panel')"
      >
        <Icon
          :name="isExportingFile ? 'i-lucide-loader-circle' : 'i-lucide-save'"
          :class="{ 'ed-spinning': isExportingFile }"
          aria-hidden="true"
        />
        {{ t('editor.file.saveEditable') }}
      </button>
    </div>
  </section>
</template>

<style scoped>
.review {
  display: flex;
  flex: 1 0 auto;
  flex-direction: column;
  gap: 20px;
  color: var(--mc-ink);
}

.block {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.block.is-options {
  gap: 14px;
}

.block.is-format,
.block.is-digital {
  gap: 12px;
}

.block.is-social {
  gap: 14px;
}

.social-group {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.social-sublabel {
  margin: 0;
  color: var(--mc-muted);
  font-size: 12px;
  font-weight: 600;
  line-height: 16px;
}

.checks {
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.check {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 4px 0;
  font-size: 13.5px;
  font-weight: 500;
  line-height: 18px;
}

.check .iconify {
  flex: none;
  width: 16px;
  height: 16px;
  color: var(--mc-mat);
}

.check.is-pending .iconify {
  color: var(--mc-muted);
}

.divider {
  height: 1px;
  margin: 0;
  border: 0;
  background: var(--mc-line);
}

.formats {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.format-card {
  display: flex;
  width: 100%;
  align-items: flex-start;
  gap: 10px;
  padding: 12px;
  border: 1px solid var(--mc-line);
  border-radius: 6px;
  background: var(--mc-bg);
  color: var(--mc-ink);
  text-align: left;
  transition:
    background 160ms ease,
    border-color 160ms ease,
    color 160ms ease;
}

.format-card:hover:not(:disabled):not(.is-active) {
  border-color: var(--mc-ink);
  background: var(--mc-surface);
}

.format-card.is-active {
  border-color: var(--mc-ink);
  background: var(--mc-ink);
  color: #ffffff;
}

.format-card:disabled {
  opacity: 0.6;
}

.format-icon {
  flex: none;
  width: 17px;
  height: 17px;
  margin-top: 1px;
  color: var(--mc-ink);
}

.format-card.is-active .format-icon {
  color: var(--mc-accent);
}

.format-copy {
  display: flex;
  min-width: 0;
  flex-direction: column;
  gap: 3px;
}

.format-name {
  font-size: 13.5px;
  font-weight: 700;
  line-height: 18px;
}

.format-desc {
  color: var(--mc-muted);
  font-size: 12px;
  line-height: 1.4;
}

.format-card.is-active .format-desc {
  color: rgb(255 255 255 / 72%);
}

.option {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.option p,
.digital-help {
  margin: 0;
  color: var(--mc-muted);
  font-size: 12.5px;
  line-height: 1.4;
}

.layout-switch {
  grid-template-columns: repeat(2, minmax(0, 1fr));
  height: 36px;
}

.layout-switch.is-three {
  grid-template-columns: repeat(3, minmax(0, 1fr));
}

.backdrop-swatch {
  flex: none;
  width: 11px;
  height: 11px;
  border-radius: 50%;
  box-shadow: inset 0 0 0 1px rgb(21 23 22 / 24%);
}

.layout-option.is-active .backdrop-swatch {
  box-shadow: inset 0 0 0 1px rgb(255 255 255 / 45%);
}

.layout-option {
  padding: 0 8px;
  font-size: 12.5px;
  line-height: 16px;
}

.layout-option .iconify {
  flex: none;
  width: 14px;
  height: 14px;
}

.error {
  display: flex;
  gap: 10px;
  margin: 0;
  padding: 12px;
  border: 1px solid rgb(232 97 47 / 45%);
  border-radius: 6px;
  background: #fff5f0;
  color: var(--mc-ink);
  font-size: 13px;
  line-height: 1.4;
}

.error .iconify {
  flex: none;
  width: 16px;
  height: 16px;
  margin-top: 1px;
  color: var(--mc-accent-hover);
}

.review-footer {
  display: flex;
  flex-direction: column;
  gap: 12px;
  margin-top: auto;
  padding-top: 4px;
}

.download-btn {
  width: 100%;
  min-height: 44px;
  height: auto;
  padding: 10px 16px;
  border-radius: 6px;
  font-size: 14px;
  line-height: 1.25;
}

.save-file-btn {
  width: 100%;
  min-height: 38px;
  border-radius: 6px;
}
</style>
