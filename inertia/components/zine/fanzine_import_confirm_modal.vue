<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from '~/composables/use_i18n'
import { useFanzineFile } from '~/composables/use_fanzine_file'
import Icon from '~/components/ui/icon.vue'
import Modal from '~/components/ui/modal.vue'

// Shown when importing a .fanzine file into an editor that already has content.
const { t } = useI18n()
const { pendingImport, isImportingFile, confirmPendingImport, cancelPendingImport } =
  useFanzineFile()

const open = computed({
  get: () => pendingImport.value !== null,
  set: (value: boolean) => {
    if (value) return
    cancelPendingImport()
  },
})

const selectedName = computed(() => pendingImport.value?.displayName ?? '')

const dialogTitle = computed(() => t('editor.file.confirmTitle', { name: selectedName.value }))

const dialogDescription = computed(() => t('editor.file.confirmBody', { name: selectedName.value }))
</script>

<template>
  <Modal
    v-model:open="open"
    :title="dialogTitle"
    :description="dialogDescription"
    overlay-class="fanzine-confirm-overlay"
    content-class="fanzine-confirm-content ed-light"
  >
    <div class="confirm">
      <p class="badge">
        <Icon name="i-lucide-triangle-alert" aria-hidden="true" />
        {{ t('editor.file.confirmBadge') }}
      </p>

      <h2 class="title">
        {{ dialogTitle }}
      </h2>

      <p class="body">
        {{ dialogDescription }}
      </p>

      <div class="actions">
        <button
          type="button"
          class="ed-btn-line"
          :disabled="isImportingFile"
          @click="cancelPendingImport"
        >
          {{ t('editor.file.confirmCancel') }}
        </button>
        <button
          type="button"
          class="ed-btn-primary"
          :disabled="isImportingFile"
          @click="confirmPendingImport"
        >
          {{ t('editor.file.confirmReplace') }}
        </button>
      </div>

      <button
        type="button"
        class="close"
        :aria-label="t('editor.ready.close')"
        @click="cancelPendingImport"
      >
        <Icon name="i-lucide-x" aria-hidden="true" />
      </button>
    </div>
  </Modal>
</template>

<style scoped>
.confirm {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 14px;
  padding: 28px 28px 24px;
  color: var(--mc-ink);
  font-family: var(--mc-font-ui);
}

.badge {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  margin: 0;
  padding: 4px 10px;
  border: 1px solid rgb(232 97 47 / 35%);
  border-radius: 4px;
  background: #fff6f2;
  color: var(--mc-accent-hover);
  font-family: var(--mc-font-mono);
  font-size: 11.5px;
  font-weight: 500;
  line-height: 15px;
}

.badge .iconify {
  width: 14px;
  height: 14px;
}

.title {
  margin: 0;
  padding-right: 32px;
  color: var(--mc-ink);
  font-family: var(--mc-font-display);
  font-size: 24px;
  font-weight: 700;
  letter-spacing: -0.02em;
  line-height: 1.15;
}

.body {
  margin: 0;
  color: var(--mc-muted);
  font-size: 14px;
  line-height: 1.5;
}

.actions {
  display: flex;
  width: 100%;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: 10px;
  margin-top: 8px;
}

.actions .ed-btn-line {
  height: 36px;
  padding: 0 14px;
  font-size: 13.5px;
}

.close {
  position: absolute;
  top: 12px;
  right: 12px;
  display: grid;
  width: 34px;
  height: 34px;
  place-items: center;
  border: 0;
  border-radius: 4px;
  background: transparent;
  color: var(--mc-muted);
  transition:
    background 160ms ease,
    color 160ms ease;
}

.close:hover {
  background: var(--mc-surface);
  color: var(--mc-ink);
}

.close .iconify {
  width: 17px;
  height: 17px;
}
</style>

<style>
/* The dialog is teleported to <body>, outside the editor shell and this component's scope. */
.fanzine-confirm-overlay {
  background: rgb(14 31 26 / 76%);
  backdrop-filter: blur(4px);
}

.fanzine-confirm-content {
  width: min(460px, 100vw - 32px);
  max-width: none;
  border: 1px solid var(--mc-line);
  border-radius: 8px;
  background: var(--mc-bg);
  box-shadow: 0 24px 64px rgb(7 18 15 / 36%);
}
</style>
