<script setup lang="ts">
import { nextTick, onBeforeUnmount, ref, useId, watch } from 'vue'

const open = defineModel<boolean>('open', { required: true })

defineProps<{
  title: string
  description?: string
  overlayClass?: string
  contentClass?: string
}>()

const id = useId()
const contentRef = ref<HTMLElement | null>(null)
let previouslyFocused: HTMLElement | null = null

function handleKeydown(event: KeyboardEvent) {
  if (event.key !== 'Escape') return
  event.preventDefault()
  event.stopPropagation()
  open.value = false
}

watch(open, async (isOpen) => {
  if (typeof window === 'undefined') return

  if (isOpen) {
    previouslyFocused = document.activeElement as HTMLElement | null
    window.addEventListener('keydown', handleKeydown, true)
    await nextTick()
    contentRef.value?.focus()
    return
  }

  window.removeEventListener('keydown', handleKeydown, true)
  previouslyFocused?.focus()
  previouslyFocused = null
})

onBeforeUnmount(() => {
  if (typeof window === 'undefined') return
  window.removeEventListener('keydown', handleKeydown, true)
})
</script>

<template>
  <Teleport to="body">
    <div v-if="open" class="ui-drawer-root">
      <div class="ui-drawer-overlay" :class="overlayClass" @click="open = false" />
      <div
        ref="contentRef"
        role="dialog"
        aria-modal="true"
        :aria-labelledby="`${id}-title`"
        :aria-describedby="description ? `${id}-desc` : undefined"
        tabindex="-1"
        class="ui-drawer-content"
        :class="contentClass"
      >
        <div class="ui-drawer-handle" aria-hidden="true" />
        <h2 :id="`${id}-title`" class="sr-only">{{ title }}</h2>
        <p v-if="description" :id="`${id}-desc`" class="sr-only">{{ description }}</p>
        <div class="ui-drawer-body ed-scroll">
          <slot />
        </div>
      </div>
    </div>
  </Teleport>
</template>

<style>
.ui-drawer-root {
  position: fixed;
  inset: 0;
  z-index: 60;
  display: flex;
  align-items: flex-end;
  justify-content: center;
}

.ui-drawer-overlay {
  position: fixed;
  inset: 0;
}

.ui-drawer-content {
  position: relative;
  z-index: 1;
  display: flex;
  width: 100%;
  max-height: 88dvh;
  flex-direction: column;
  outline: none;
}

.ui-drawer-handle {
  width: 44px;
  height: 4px;
  margin: 10px auto 4px;
  flex: none;
  background: rgb(11 10 9 / 25%);
}

.ui-drawer-body {
  overflow-y: auto;
  padding: 12px 16px 24px;
}
</style>
