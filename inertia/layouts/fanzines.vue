<script setup lang="ts">
import { onMounted, onUnmounted, watch } from 'vue'
import { usePage } from '@inertiajs/vue3'
import ZineToaster from '~/components/zine/zine_toaster.vue'
import { useZineToast } from '~/composables/use_zine_toast'

const page = usePage()
const { add } = useZineToast()

let stopFlashWatcher: (() => void) | undefined

onMounted(() => {
  stopFlashWatcher = watch(
    () => page.flash,
    (flash) => {
      if (flash?.error) {
        add({ title: flash.error, color: 'error' })
      }

      if (flash?.success) {
        add({ title: flash.success })
      }
    },
    { immediate: true }
  )
})

onUnmounted(() => {
  stopFlashWatcher?.()
})
</script>

<template>
  <slot />
  <ZineToaster />
</template>
