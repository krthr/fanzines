<script setup lang="ts">
import { onMounted, onUnmounted, watch } from 'vue'
import { router, usePage } from '@inertiajs/vue3'
import ZineToaster from '~/components/zine/zine_toaster.vue'
import { useI18n } from '~/composables/use_i18n'
import { usePwa } from '~/composables/use_pwa'
import { useZineToast } from '~/composables/use_zine_toast'

const page = usePage()
const { t } = useI18n()
const { add, remove } = useZineToast()
const { isOffline, hasUpdate, applyUpdate } = usePwa()

let stopFlashWatcher: (() => void) | undefined
let stopOfflineWatcher: (() => void) | undefined
let stopUpdateWatcher: (() => void) | undefined
let stopNetworkErrorListener: (() => void) | undefined
let offlineToastId: number | null = null
let updateToastId: number | null = null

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

  stopOfflineWatcher = watch(isOffline, (offline) => {
    if (!offline) {
      if (offlineToastId !== null) {
        remove(offlineToastId)
        offlineToastId = null
      }
      return
    }

    const item = add({
      title: t('app.pwa.offlineTitle'),
      description: t('app.pwa.offlineDescription'),
      duration: 6000,
      onDismiss: () => {
        offlineToastId = null
      },
    })
    offlineToastId = item.id
  })

  stopUpdateWatcher = watch(
    hasUpdate,
    (available) => {
      if (!available || updateToastId !== null) {
        return
      }

      const item = add({
        title: t('app.pwa.updateTitle'),
        description: t('app.pwa.updateDescription'),
        duration: 0,
        actions: [
          {
            label: t('app.pwa.updateAction'),
            icon: 'i-lucide-refresh-cw',
            onClick: () => applyUpdate(),
          },
        ],
        onDismiss: () => {
          updateToastId = null
        },
      })
      updateToastId = item.id
    },
    { immediate: true }
  )

  stopNetworkErrorListener = router.on('networkError', () => {
    if (!isOffline.value) {
      return
    }

    add({
      title: t('app.pwa.offlineNavigation'),
      color: 'error',
    })
  })
})

onUnmounted(() => {
  stopFlashWatcher?.()
  stopOfflineWatcher?.()
  stopUpdateWatcher?.()
  stopNetworkErrorListener?.()
})
</script>

<template>
  <slot />
  <ZineToaster />
</template>
