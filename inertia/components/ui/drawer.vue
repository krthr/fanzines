<script setup lang="ts">
import { nextTick, onBeforeUnmount, ref, useId, watch } from 'vue'

const open = defineModel<boolean>('open', { required: true })

defineProps<{
  title: string
  description?: string
  overlayClass?: string
  contentClass?: string
}>()

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(',')

const id = useId()
const contentRef = ref<HTMLElement | null>(null)
let previouslyFocused: HTMLElement | null = null
let previousBodyOverflow: string | null = null

function handleKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape') {
    event.preventDefault()
    event.stopPropagation()
    open.value = false
    return
  }

  if (event.key !== 'Tab' || !contentRef.value) return

  const focusable = Array.from(contentRef.value.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR))
  if (focusable.length === 0) {
    event.preventDefault()
    contentRef.value.focus()
    return
  }

  const first = focusable[0]!
  const last = focusable[focusable.length - 1]!
  const active = document.activeElement as HTMLElement | null

  if (event.shiftKey && (active === first || active === contentRef.value)) {
    event.preventDefault()
    last.focus()
  } else if (!event.shiftKey && active === last) {
    event.preventDefault()
    first.focus()
  }
}

function lockBodyScroll() {
  if (previousBodyOverflow !== null) return
  previousBodyOverflow = document.body.style.overflow
  document.body.style.overflow = 'hidden'
}

function unlockBodyScroll() {
  if (previousBodyOverflow === null) return
  document.body.style.overflow = previousBodyOverflow
  previousBodyOverflow = null
}

watch(
  open,
  async (isOpen) => {
    if (typeof window === 'undefined') return

    if (isOpen) {
      previouslyFocused = document.activeElement as HTMLElement | null
      lockBodyScroll()
      window.addEventListener('keydown', handleKeydown, true)
      await nextTick()
      contentRef.value?.focus()
      return
    }

    window.removeEventListener('keydown', handleKeydown, true)
    unlockBodyScroll()
    previouslyFocused?.focus()
    previouslyFocused = null
  },
  { immediate: true }
)

onBeforeUnmount(() => {
  if (typeof window === 'undefined') return
  window.removeEventListener('keydown', handleKeydown, true)
  unlockBodyScroll()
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
