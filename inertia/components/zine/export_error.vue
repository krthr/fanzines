<script setup lang="ts">
import { onMounted, ref } from 'vue'
import Icon from '~/components/ui/icon.vue'

defineProps<{ message: string }>()

const alert = ref<HTMLElement>()
onMounted(() => alert.value?.scrollIntoView({ block: 'nearest' }))
</script>

<template>
  <p ref="alert" class="error" role="alert">
    <Icon name="i-lucide-triangle-alert" aria-hidden="true" />
    {{ message }}
  </p>
</template>

<style scoped>
.error {
  /* Keep the adjacent download action in view in short panels and dialogs. */
  scroll-margin-block: 64px;
  flex: none;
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
</style>
