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
    <div v-if="open" class="ui-modal-root">
      <div class="ui-modal-overlay" :class="overlayClass" @click="open = false" />
      <div
        ref="contentRef"
        role="dialog"
        aria-modal="true"
        :aria-labelledby="`${id}-title`"
        :aria-describedby="description ? `${id}-desc` : undefined"
        tabindex="-1"
        class="ui-modal-content"
        :class="contentClass"
      >
        <h2 :id="`${id}-title`" class="sr-only">{{ title }}</h2>
        <p v-if="description" :id="`${id}-desc`" class="sr-only">{{ description }}</p>
        <slot />
      </div>
    </div>
  </Teleport>
</template>

<style>
.ui-modal-root {
  position: fixed;
  inset: 0;
  z-index: 60;
  display: grid;
  place-items: center;
  padding: 16px;
}

.ui-modal-overlay {
  position: fixed;
  inset: 0;
}

.ui-modal-content {
  position: relative;
  z-index: 1;
  outline: none;
}
</style>
