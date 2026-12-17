import { nextTick, onBeforeUnmount, useId, watch, type Ref } from 'vue'

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(',')

let openDialogCount = 0
let savedBodyOverflow = ''

export function useDialog(open: Ref<boolean>, contentRef: Ref<HTMLElement | null>) {
  const id = useId()
  let previouslyFocused: HTMLElement | null = null
  let isTrackedOpen = false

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
    if (isTrackedOpen) return
    isTrackedOpen = true
    if (openDialogCount === 0) {
      savedBodyOverflow = document.body.style.overflow
      document.body.style.overflow = 'hidden'
    }
    openDialogCount++
  }

  function unlockBodyScroll() {
    if (!isTrackedOpen) return
    isTrackedOpen = false
    openDialogCount = Math.max(0, openDialogCount - 1)
    if (openDialogCount === 0) {
      document.body.style.overflow = savedBodyOverflow
    }
  }

  watch(
    open,
    async (isOpen) => {
      if (typeof window === 'undefined') return

      if (isOpen) {
        previouslyFocused = document.activeElement as HTMLElement | null
        lockBodyScroll()
        window.addEventListener('keydown', handleKeydown)
        await nextTick()
        if (!open.value) return
        contentRef.value?.focus()
        return
      }

      window.removeEventListener('keydown', handleKeydown)
      unlockBodyScroll()
      if (openDialogCount === 0 && previouslyFocused?.isConnected) {
        previouslyFocused.focus()
      }
      previouslyFocused = null
    },
    { immediate: true }
  )

  onBeforeUnmount(() => {
    if (typeof window === 'undefined') return
    window.removeEventListener('keydown', handleKeydown)
    unlockBodyScroll()
  })

  return { id }
}
