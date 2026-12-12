<script setup lang="ts">
import { computed, watch } from 'vue'
import LocalizedLink from '~/components/localized_link.vue'
import Icon from '~/components/ui/icon.vue'
import { useCloudZine } from '~/composables/use_cloud_zine'
import { useFanzineFile } from '~/composables/use_fanzine_file'
import { useZineAnalytics } from '~/composables/use_zine_analytics'
import { useI18n } from '~/composables/use_i18n'

const props = defineProps<{ label: string; local?: string }>()
defineEmits<{ retry: []; resolve: [] }>()

const { t } = useI18n()
const { trackZineEvent } = useZineAnalytics()
const { saveStatus, failedSave, conflictInfo } = useCloudZine()
const { exportFanzine, isExportingFile } = useFanzineFile()
const needsAttention = computed(() =>
  ['error', 'conflict', 'unavailable'].includes(props.local ?? saveStatus.value)
)
watch(
  () => !props.local && failedSave.value?.canUpgrade && failedSave.value.quota,
  (quota) => {
    if (quota) trackZineEvent('upgrade_prompt_viewed', { source: 'quota', quota })
  },
  { immediate: true, flush: 'post' }
)
const reason = computed(() => {
  if (props.local || !failedSave.value) return ''
  if (failedSave.value.quota === 'images') return t('zines.recovery.imageLimit')
  if (failedSave.value.quota === 'drafts') return t('zines.recovery.draftLimit')
  return t('zines.recovery.paused')
})
</script>

<template>
  <div class="cloud-status" :class="{ 'needs-attention': needsAttention }">
    <div role="status" aria-atomic="true" class="message">
      <Icon
        :name="
          needsAttention ? 'i-lucide-triangle-alert' : local ? 'i-lucide-save' : 'i-lucide-cloud'
        "
        aria-hidden="true"
      />
      <span>
        <strong :data-testid="local ? 'local-save-status' : 'cloud-save-status'">{{
          label
        }}</strong>
        <span v-if="reason"> · {{ reason }}</span>
      </span>
    </div>
    <template v-if="needsAttention">
      <div class="actions">
        <button
          v-if="local ? local === 'error' : failedSave"
          class="ed-btn-primary"
          type="button"
          @click="$emit('retry')"
        >
          {{ t('zines.actions.retrySave') }}
        </button>
        <button
          v-if="!local && conflictInfo"
          class="ed-btn-primary"
          type="button"
          @click="$emit('resolve')"
        >
          {{ t('zines.recovery.resolve') }}
        </button>
        <button
          class="ed-btn-outline"
          type="button"
          :disabled="isExportingFile"
          @click="exportFanzine(local ? 'local_recovery' : 'cloud_recovery')"
        >
          <Icon name="i-lucide-file-down" aria-hidden="true" />
          {{ t(local ? 'zines.local.download' : 'editor.file.save') }}
        </button>
      </div>
      <div v-if="!local && failedSave?.quota" class="actions">
        <LocalizedLink to="zines" target="_blank" rel="noopener">
          {{ t('zines.recovery.manage') }}
          <Icon name="i-lucide-external-link" aria-hidden="true" />
        </LocalizedLink>
        <LocalizedLink
          v-if="failedSave.canUpgrade"
          to="pro"
          target="_blank"
          rel="noopener"
          @click="trackZineEvent('upgrade_clicked', { source: 'quota', quota: failedSave?.quota })"
        >
          {{ t('billing.actions.upgradeToPro') }}
          <Icon name="i-lucide-external-link" aria-hidden="true" />
        </LocalizedLink>
      </div>
    </template>
  </div>
</template>

<style scoped>
.cloud-status,
.message,
.actions,
.actions a {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
}

.cloud-status {
  flex: none;
  flex-wrap: wrap;
  padding: 4px 10px;
  border-bottom: 1px solid var(--mc-line);
  background: var(--mc-surface);
  color: var(--mc-muted);
  font-size: 12px;
}

.message .iconify {
  flex: none;
  width: 15px;
  height: 15px;
}

.needs-attention {
  gap: 6px 16px;
  padding-block: 8px;
  color: var(--mc-ink);
  line-height: 1.4;
}

.needs-attention .message {
  max-width: 32rem;
}

.needs-attention strong,
.needs-attention .message .iconify {
  color: #b42318;
}

.actions {
  flex-wrap: wrap;
}

.actions button {
  padding-inline: 10px;
  font-size: 13px;
}

.actions a {
  min-height: 36px;
  padding-inline: 4px;
  color: inherit;
  font-weight: 600;
  text-decoration: underline;
  text-underline-offset: 3px;
}

.actions a .iconify {
  width: 13px;
  height: 13px;
}
</style>
