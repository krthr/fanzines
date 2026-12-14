<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { router, usePage } from '@inertiajs/vue3'
import PwaInstallModal from '~/components/pwa_install_modal.vue'
import ZineToaster from '~/components/zine/zine_toaster.vue'
import { useI18n } from '~/composables/use_i18n'
import { usePwa } from '~/composables/use_pwa'
import { useZineRuntime } from '~/composables/use_zine_session'
import { useZineStore } from '~/composables/use_zine_store'
import { useZineToast } from '~/composables/use_zine_toast'

const page = usePage()
const { t } = useI18n()
const { add, remove } = useZineToast()
const zineRuntime = useZineRuntime()
const { hasContent: storeHasContent, resetSession } = useZineStore()
const runtimeHasContent = ref(zineRuntime.hasActiveContent)
const hasContent = computed(() => storeHasContent.value || runtimeHasContent.value)
const { isOffline, hasUpdate, applyUpdate } = usePwa()

let stopFlashWatcher: (() => void) | undefined
let stopOfflineWatcher: (() => void) | undefined
let stopUpdateWatcher: (() => void) | undefined
let stopUserWatcher: (() => void) | undefined
let stopNetworkErrorListener: (() => void) | undefined
let stopRuntimeContentListener: (() => void) | undefined
let offlineToastId: number | null = null
let updateToastId: number | null = null

onMounted(() => {
  runtimeHasContent.value = zineRuntime.hasActiveContent
  stopRuntimeContentListener = zineRuntime.subscribeContent((next) => {
    runtimeHasContent.value = next
  })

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
    [hasUpdate, hasContent],
    ([available, dirty]) => {
      if (!available || dirty) {
        if (updateToastId !== null) {
          remove(updateToastId)
          updateToastId = null
        }
        return
      }

      if (updateToastId !== null) {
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
            onClick: () => {
              if (hasContent.value) {
                return
              }
              applyUpdate()
            },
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

  stopUserWatcher = watch(
    () => page.props.user?.id ?? null,
    (nextUserId, previousUserId) => {
      if (nextUserId === previousUserId) {
        return
      }

      if (previousUserId !== null) {
        resetSession()
      }
      void zineRuntime.syncAccount(nextUserId, previousUserId)
    }
  )

  stopNetworkErrorListener = router.on('networkError', (event) => {
    if (!isOffline.value) {
      return
    }

    event.preventDefault()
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
  stopUserWatcher?.()
  stopNetworkErrorListener?.()
  stopRuntimeContentListener?.()
})
</script>

<template>
  <slot />
  <PwaInstallModal />
  <ZineToaster />
</template>
