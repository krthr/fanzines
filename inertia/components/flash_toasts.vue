<script setup lang="ts">
import 'vue-sonner/style.css'
import { onMounted, onUnmounted, watch } from 'vue'
import { usePage } from '@inertiajs/vue3'
import { toast, Toaster } from 'vue-sonner'
import { CircleAlert, CircleCheck } from '@lucide/vue'

const page = usePage()

let stopFlashWatcher: (() => void) | undefined

watch(
  () => page.url,
  () => toast.dismiss()
)

onMounted(() => {
  stopFlashWatcher = watch(
    () => page.flash,
    (flash) => {
      if (flash.error) toast.error(flash.error, { id: 'flash' })
      if (flash.success) toast.success(flash.success, { id: 'flash' })
    },
    { immediate: true }
  )
})

onUnmounted(() => stopFlashWatcher?.())
</script>

<template>
  <Toaster position="top-center" :toast-options="{ unstyled: true }">
    <template #success-icon>
      <CircleCheck :size="18" :stroke-width="1.8" />
    </template>
    <template #error-icon>
      <CircleAlert :size="18" :stroke-width="1.8" />
    </template>
  </Toaster>
</template>
