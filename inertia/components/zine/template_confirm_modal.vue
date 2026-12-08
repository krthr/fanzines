<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from '~/composables/use_i18n'
import { useZineTemplates } from '~/composables/use_zine_templates'
import Icon from '~/components/ui/icon.vue'
import Modal from '~/components/ui/modal.vue'

// Shown only when the user picks a whole-zine starter on a zine that already has content.
const { t } = useI18n()
const { pendingTemplateId, templateName, confirmPendingTemplate, cancelPendingTemplate } =
  useZineTemplates()

const open = computed({
  get: () => pendingTemplateId.value !== null,
  set: (value: boolean) => {
    if (value) return
    cancelPendingTemplate()
  },
})

const selectedName = computed(() =>
  pendingTemplateId.value ? templateName(pendingTemplateId.value) : ''
)

const dialogTitle = computed(() =>
  t('editor.starters.confirmTitle', { template: selectedName.value })
)

const dialogDescription = computed(() =>
  t('editor.starters.confirmBody', { template: selectedName.value })
)
</script>

<template>
  <Modal
    v-model:open="open"
    :title="dialogTitle"
    :description="dialogDescription"
    overlay-class="template-confirm-overlay"
    content-class="template-confirm-content ed-light"
  >
    <div class="confirm">
      <p class="badge">
        <Icon name="i-lucide-triangle-alert" aria-hidden="true" />
        {{ t('editor.starters.confirmBadge') }}
      </p>

      <h2 class="title">
        {{ dialogTitle }}
      </h2>

      <p class="body">
        {{ dialogDescription }}
      </p>

      <div class="actions">
        <button type="button" class="ed-btn-line" @click="cancelPendingTemplate">
          {{ t('editor.starters.confirmCancel') }}
        </button>
        <button type="button" class="ed-btn-primary" @click="confirmPendingTemplate">
          {{ t('editor.starters.confirmReplace') }}
        </button>
      </div>

      <button
        type="button"
        class="close"
        :aria-label="t('editor.ready.close')"
        @click="cancelPendingTemplate"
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

.actions {
  display: flex;
  width: 100%;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: 10px;
  margin-top: 6px;
}

.actions .ed-btn-line {
  padding: 12px 16px;
  font-size: 14px;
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
/* The dialog is teleported to <body>, outside the editor shell and this component's scope. */
.template-confirm-overlay {
  background: rgb(11 10 9 / 80%);
  backdrop-filter: blur(4px);
}

.template-confirm-content {
  width: min(460px, 100vw - 32px);
  max-width: none;
  border-radius: 0;
  background: var(--ink);
  box-shadow: 10px 10px 0 var(--orange);
}
</style>
