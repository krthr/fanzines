<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from '~/composables/use_i18n'
import { usePwa } from '~/composables/use_pwa'
import Icon from '~/components/ui/icon.vue'
import Modal from '~/components/ui/modal.vue'

const { t } = useI18n()
const { isInstallGuideOpen, safariInstallTarget } = usePwa()

const isMac = computed(() => safariInstallTarget.value === 'macos')
const badge = computed(() => t(isMac.value ? 'app.pwa.macBadge' : 'app.pwa.iosBadge'))
const title = computed(() => t(isMac.value ? 'app.pwa.macTitle' : 'app.pwa.iosTitle'))
const intro = computed(() => t(isMac.value ? 'app.pwa.macIntro' : 'app.pwa.iosIntro'))
const stepShare = computed(() => t(isMac.value ? 'app.pwa.macStepShare' : 'app.pwa.iosStepShare'))
const stepAdd = computed(() => t(isMac.value ? 'app.pwa.macStepAdd' : 'app.pwa.iosStepAdd'))

function close() {
  isInstallGuideOpen.value = false
}
</script>

<template>
  <Modal
    v-model:open="isInstallGuideOpen"
    :title="title"
    :description="intro"
    overlay-class="pwa-install-overlay"
    content-class="pwa-install-content ed-light"
  >
    <div class="guide">
      <p class="badge">
        <Icon name="i-lucide-download" aria-hidden="true" />
        {{ badge }}
      </p>

      <h2 class="title">
        {{ title }}
      </h2>

      <p class="body">
        {{ intro }}
      </p>

      <ol class="steps">
        <li class="step">
          <span class="step-icon" aria-hidden="true">
            <Icon name="i-lucide-share" />
          </span>
          <span>{{ stepShare }}</span>
        </li>
        <li class="step">
          <span class="step-icon" aria-hidden="true">
            <Icon name="i-lucide-square-plus" />
          </span>
          <span>{{ stepAdd }}</span>
        </li>
      </ol>

      <div class="actions">
        <button type="button" class="ed-btn-primary" @click="close">
          {{ t('app.pwa.iosClose') }}
        </button>
      </div>

      <button type="button" class="close" :aria-label="t('editor.ready.close')" @click="close">
        <Icon name="i-lucide-x" aria-hidden="true" />
      </button>
    </div>
  </Modal>
</template>

<style scoped>
.guide {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 16px;
  padding: 28px 28px 24px;
  outline: 2px solid var(--ink-dark);
  outline-offset: -2px;
  color: var(--ink-dark);
  font-family: var(--font-body);
}

.badge {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  margin: 0;
  padding: 5px 10px;
  background: var(--acid);
  font-family: var(--font-type);
  font-size: 13px;
  line-height: 13px;
}

.badge .iconify {
  width: 14px;
  height: 14px;
}

.title {
  margin: 0;
  padding-right: 32px;
  font-family: var(--font-display);
  font-size: 28px;
  font-weight: 400;
  letter-spacing: 0.5px;
  line-height: 1.05;
  text-transform: uppercase;
}

.body {
  margin: 0;
  color: var(--text-dark);
  font-size: 14px;
  line-height: 1.45;
}

.steps {
  display: flex;
  width: 100%;
  flex-direction: column;
  gap: 10px;
}

.step {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 10px 12px;
  border: 1px solid rgb(11 10 9 / 18%);
  background: var(--paper);
  color: var(--ink-dark);
  font-size: 14px;
  line-height: 1.4;
}

.step-icon {
  display: grid;
  flex: none;
  width: 30px;
  height: 30px;
  place-items: center;
  background: var(--ink-dark);
  color: var(--ink);
}

.step-icon .iconify {
  width: 16px;
  height: 16px;
}

.actions {
  display: flex;
  width: 100%;
  justify-content: flex-end;
  margin-top: 4px;
}

.close {
  position: absolute;
  top: 10px;
  right: 10px;
  display: grid;
  width: 36px;
  height: 36px;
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
</style>

<style>
/* The dialog is teleported to <body>, outside this component's scope. */
.pwa-install-overlay {
  background: rgb(11 10 9 / 80%);
  backdrop-filter: blur(4px);
}

.pwa-install-content {
  width: min(440px, 100vw - 32px);
  max-width: none;
  border-radius: 0;
  background: var(--ink);
  box-shadow: 10px 10px 0 var(--orange);
}
</style>
