<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from '~/composables/use_i18n'
import FoldGuide from '~/components/zine/fold_guide.vue'
import ZinePageRender from '~/components/zine/zine_page_render.vue'
import { getPdfExportFilename, useZineExport } from '~/composables/use_zine_export'
import { getSocialSlideSize, SOCIAL_CAROUSEL_BACKDROPS } from '~/utils/export_social'
import { toLines } from '~/utils/text_lines'
import Icon from '~/components/ui/icon.vue'
import Modal from '~/components/ui/modal.vue'

// Shown after a successful export: folding instructions for the A4 print sheet,
// a cover preview for the digital PDF, or a framed slide preview for the social carousel ZIP.
const open = defineModel<boolean>('open', { required: true })

const emit = defineEmits<{
  'download-again': []
  'back-to-editor': []
}>()

const { t } = useI18n()
const { isExporting, exportError, lastExportFormat, lastSocialAspect, lastSocialBackdrop } =
  useZineExport()

const isPrint = computed(() => lastExportFormat.value === 'print_sheet')
const isSocial = computed(() => lastExportFormat.value === 'social_carousel')
const isDigitalSpreads = computed(() => lastExportFormat.value === 'digital_spreads')
const filename = computed(() => getPdfExportFilename(lastExportFormat.value))
const socialSlideSize = computed(() => getSocialSlideSize(lastSocialAspect.value))
const socialBackdropColor = computed(() => SOCIAL_CAROUSEL_BACKDROPS[lastSocialBackdrop.value])

const dialogTitle = computed(() => {
  if (isPrint.value) return t('editor.ready.dialogTitle')
  if (isSocial.value) return t('editor.ready.social.dialogTitle')
  return t('editor.ready.digital.dialogTitle')
})
const dialogDescription = computed(() => {
  if (isPrint.value) return t('editor.ready.dialogDescription')
  if (isSocial.value) return t('editor.ready.social.dialogDescription')
  return t('editor.ready.digital.dialogDescription')
})
const stickerText = computed(() => {
  if (isPrint.value) return t('editor.ready.sticker')
  if (isSocial.value) return t('editor.ready.social.sticker')
  return t('editor.ready.digital.sticker')
})
const headingLines = computed(() => {
  if (isPrint.value) return toLines(t('editor.ready.title'))
  if (isSocial.value) return toLines(t('editor.ready.social.title'))
  return toLines(t('editor.ready.digital.title'))
})
const fileIcon = computed(() => (isSocial.value ? 'i-lucide-file-archive' : 'i-lucide-file-text'))
const calloutIcon = computed(() => {
  if (isPrint.value) return 'i-lucide-printer'
  if (isSocial.value) return 'i-lucide-images'
  return isDigitalSpreads.value ? 'i-lucide-book-open' : 'i-lucide-file-text'
})
const calloutTitle = computed(() => {
  if (isPrint.value) return t('editor.ready.printTitle')
  if (isSocial.value) {
    return t('editor.ready.social.calloutTitle', {
      width: socialSlideSize.value.width,
      height: socialSlideSize.value.height,
    })
  }
  return isDigitalSpreads.value
    ? t('editor.ready.digital.spreadsTitle')
    : t('editor.ready.digital.pagesTitle')
})
const calloutText = computed(() => {
  if (isPrint.value) return t('editor.ready.printText')
  if (isSocial.value) return t('editor.ready.social.calloutText')
  return isDigitalSpreads.value
    ? t('editor.ready.digital.spreadsText')
    : t('editor.ready.digital.pagesText')
})
</script>

<template>
  <Modal
    v-model:open="open"
    :title="dialogTitle"
    :description="dialogDescription"
    overlay-class="pdf-ready-overlay"
    content-class="pdf-ready-content ed-light"
  >
    <div class="ready">
      <div class="preview">
        <FoldGuide v-if="isPrint" class="guide" />
        <div v-else-if="isSocial" class="social-preview">
          <div
            class="social-slide-frame"
            :class="[
              `is-${lastSocialBackdrop}`,
              { 'is-square': lastSocialAspect === '1:1', 'is-story': lastSocialAspect === '9:16' },
            ]"
            :style="{ background: socialBackdropColor }"
          >
            <div class="social-cover-frame">
              <ZinePageRender page-id="front-cover" :width="200" />
            </div>
          </div>
        </div>
        <div v-else class="cover-preview">
          <div class="cover-frame">
            <ZinePageRender page-id="front-cover" :width="240" />
          </div>
        </div>
        <p class="file">
          <Icon :name="fileIcon" aria-hidden="true" />
          {{ filename }}
        </p>
      </div>

      <div class="content">
        <p class="sticker">
          {{ stickerText }}
        </p>
        <h2 class="title">
          <span v-for="line in headingLines" :key="line">{{ line }}</span>
        </h2>

        <div class="callout">
          <Icon :name="calloutIcon" aria-hidden="true" />
          <div>
            <p class="callout-title">
              {{ calloutTitle }}
            </p>
            <p class="callout-text">
              {{ calloutText }}
            </p>
          </div>
        </div>

        <ol v-if="isPrint" class="steps">
          <li>{{ t('editor.ready.stepFold') }}</li>
          <li>{{ t('editor.ready.stepOpen') }}</li>
        </ol>

        <p v-if="exportError" class="error" role="alert">
          {{ exportError }}
        </p>

        <div class="buttons">
          <button
            type="button"
            class="ed-btn-primary is-tall"
            :disabled="isExporting"
            @click="emit('download-again')"
          >
            {{ t('editor.ready.downloadAgain') }}
            <Icon
              :name="isExporting ? 'i-lucide-loader-circle' : 'i-lucide-download'"
              :class="{ 'is-spinning': isExporting }"
              aria-hidden="true"
            />
          </button>
        </div>

        <button type="button" class="back" @click="emit('back-to-editor')">
          <Icon name="i-lucide-arrow-left" aria-hidden="true" />
          {{ t('editor.ready.back') }}
        </button>
      </div>

      <button
        type="button"
        class="close"
        :aria-label="t('editor.ready.close')"
        @click="open = false"
      >
        <Icon name="i-lucide-x" aria-hidden="true" />
      </button>
    </div>
  </Modal>
</template>

<style scoped>
.ready {
  position: relative;
  display: grid;
  grid-template-columns: 440px minmax(0, 1fr);
  min-height: 580px;
  /* The frame's 2px stroke sits inside the 920 × 580 box. */
  outline: 2px solid var(--ink-dark);
  outline-offset: -2px;
  color: var(--ink-dark);
  font-family: var(--font-body);
}

.preview {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 14px;
  padding: 24px 22px 24px 24px;
  border-right: 2px solid var(--ink-dark);
  background: #fff;
}

.guide {
  width: 100%;
  max-width: 392px;
}

.cover-preview,
.social-preview {
  display: flex;
  width: 100%;
  align-items: center;
  justify-content: center;
  padding: 8px 10px 12px 6px;
}

.social-slide-frame {
  display: flex;
  width: min(280px, 100%);
  aspect-ratio: 4 / 5;
  align-items: center;
  justify-content: center;
  padding: 9%;
  border: 2px solid var(--ink-dark);
  box-shadow: 10px 10px 0 var(--orange);
}

.social-slide-frame.is-square {
  aspect-ratio: 1 / 1;
}

.social-slide-frame.is-story {
  width: min(210px, 100%);
  aspect-ratio: 9 / 16;
}

.social-cover-frame {
  position: relative;
  height: 100%;
  aspect-ratio: 148.5 / 210;
  overflow: hidden;
  background: #fff;
  box-shadow: 0 12px 26px rgb(11 10 9 / 28%);
}

.social-slide-frame.is-story .social-cover-frame {
  width: 100%;
  height: auto;
}

.social-slide-frame.is-studio .social-cover-frame {
  box-shadow:
    0 14px 32px rgb(0 0 0 / 60%),
    0 0 0 1px rgb(255 255 255 / 12%);
}

.social-slide-frame.is-white .social-cover-frame {
  box-shadow:
    0 10px 24px rgb(11 10 9 / 18%),
    0 0 0 1px rgb(11 10 9 / 10%);
}

.social-cover-frame::before {
  position: absolute;
  inset: 0 auto 0 0;
  z-index: 1;
  width: 8px;
  background: linear-gradient(to right, rgb(11 10 9 / 18%), transparent);
  content: '';
  pointer-events: none;
}

.cover-frame {
  position: relative;
  width: min(240px, 100%);
  aspect-ratio: 148.5 / 210;
  overflow: hidden;
  border: 2px solid var(--ink-dark);
  background: #fff;
  box-shadow: 10px 10px 0 var(--orange);
}

.cover-frame::before {
  position: absolute;
  inset: 0 auto 0 0;
  z-index: 1;
  width: 10px;
  background: linear-gradient(to right, rgb(11 10 9 / 18%), transparent);
  content: '';
  pointer-events: none;
}

.file {
  display: flex;
  align-items: center;
  gap: 8px;
  margin: 0;
  font-family: var(--font-type);
  font-size: 13px;
  line-height: 13px;
}

.file .iconify {
  width: 16px;
  height: 16px;
  color: var(--orange);
}

.content {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  justify-content: center;
  gap: 20px;
  padding: 32px;
}

.sticker {
  /* The tilt makes it taller than its box; the margin keeps the column where the frame has it. */
  margin: 2px 0;
  padding: 5px 10px;
  background: var(--acid);
  font-family: var(--font-type);
  font-size: 14px;
  line-height: 14px;
  transform: rotate(2deg);
}

.title {
  margin: 0;
  font-family: var(--font-display);
  font-size: 52px;
  font-weight: 400;
  line-height: 0.95;
  text-transform: uppercase;
}

.title span {
  display: block;
}

.callout {
  display: flex;
  align-self: stretch;
  gap: 12px;
  padding: 12px;
  border: 2px solid var(--ink-dark);
  background: var(--acid);
}

.callout .iconify {
  flex: none;
  width: 22px;
  height: 22px;
}

.callout-title {
  margin: 0 0 4px;
  font-size: 17px;
  font-weight: 800;
  line-height: 21px;
}

.callout-text {
  margin: 0;
  font-size: 14px;
  line-height: 1.4;
}

.steps {
  display: flex;
  align-self: stretch;
  flex-direction: column;
  gap: 12px;
  margin: 0;
  padding: 0;
  color: var(--text-dark);
  counter-reset: fold;
  font-size: 15px;
  line-height: 1.4;
  list-style: none;
}

.steps li {
  display: flex;
  align-items: center;
  gap: 12px;
  counter-increment: fold;
}

.steps li::before {
  display: grid;
  flex: none;
  width: 26px;
  height: 26px;
  place-items: center;
  background: var(--ink-dark);
  color: var(--ink);
  content: counter(fold);
  font-family: var(--font-type);
  font-size: 13px;
  line-height: 13px;
}

.error {
  margin: 0;
  padding: 10px 12px;
  border: 1px solid var(--orange-deep);
  background: #f6ddd2;
  font-size: 13px;
  line-height: 1.4;
}

.buttons {
  padding-top: 8px;
}

.back {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--text-dark);
  font-size: 14px;
  font-weight: 500;
  line-height: 18px;
  text-underline-offset: 4px;
}

.back:hover {
  color: var(--ink-dark);
  text-decoration: underline;
}

.back .iconify {
  width: 15px;
  height: 15px;
}

.close {
  position: absolute;
  top: 12px;
  right: 8px;
  display: grid;
  width: 40px;
  height: 40px;
  place-items: center;
  border: 0;
  background: transparent;
  color: var(--ink-dark);
}

.close:hover {
  background: rgb(11 10 9 / 8%);
}

.close .iconify {
  width: 18px;
  height: 18px;
}

.is-spinning {
  animation: ready-spin 900ms linear infinite;
}

@keyframes ready-spin {
  to {
    transform: rotate(360deg);
  }
}

@media (max-width: 1023.98px) {
  .ready {
    grid-template-columns: minmax(0, 1fr);
    min-height: 0;
  }

  .preview {
    padding: 20px 56px 16px;
    border-right: 0;
    border-bottom: 2px solid var(--ink-dark);
  }

  .guide {
    max-width: 260px;
  }

  .cover-frame {
    width: min(176px, 100%);
    box-shadow: 8px 8px 0 var(--orange);
  }

  .social-slide-frame {
    width: min(216px, 100%);
    box-shadow: 8px 8px 0 var(--orange);
  }

  .content {
    gap: 16px;
    padding: 20px;
  }

  .title {
    font-size: 40px;
  }
}
</style>

<style>
/* The dialog is teleported to <body>, outside the editor shell and this component's scope. */
.pdf-ready-overlay {
  background: rgb(11 10 9 / 80%);
  backdrop-filter: blur(4px);
}

.pdf-ready-content {
  width: min(920px, 100vw - 32px);
  max-width: none;
  max-height: calc(100dvh - 32px);
  overflow-y: auto;
  border-radius: 0;
  background: var(--ink);
  box-shadow: 12px 12px 0 var(--orange);
}
</style>
