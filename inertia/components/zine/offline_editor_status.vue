<script setup lang="ts">
import { onMounted } from 'vue'
import { prepareOfflineEditor, usePwa } from '~/composables/use_pwa'
import { useI18n } from '~/composables/use_i18n'

const { editorReady } = usePwa()
const { t } = useI18n()

onMounted(() => {
  if (editorReady.value !== undefined) void prepareOfflineEditor(editorReady.value)
})
</script>

<template>
  <small role="status">{{
    t(
      editorReady === undefined
        ? 'app.pwa.offlinePreparing'
        : editorReady
          ? 'app.pwa.offlineReady'
          : 'app.pwa.offlineUnavailable'
    )
  }}</small>
</template>

<style scoped>
small {
  display: block;
  max-width: 16rem;
  padding: 8px 10px;
  border-top: 1px solid var(--mc-line);
  color: var(--mc-muted);
  font-size: 13px;
}
</style>
