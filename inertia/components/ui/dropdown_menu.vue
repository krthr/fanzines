<script setup lang="ts">
import { nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import Icon from '~/components/ui/icon.vue'

export type DropdownItem = {
  label: string
  icon?: string
  onSelect: () => void
}

const props = withDefaults(
  defineProps<{
    items: DropdownItem[]
    side?: 'top' | 'bottom'
  }>(),
  {
    side: 'bottom',
  }
)

const open = ref(false)
const rootRef = ref<HTMLElement | null>(null)
const menuRef = ref<HTMLElement | null>(null)
const activeIndex = ref(0)

function toggle() {
  open.value = !open.value
}

function close(restoreFocus = false) {
  if (!open.value) return
  open.value = false
  if (restoreFocus) {
    const trigger = rootRef.value?.querySelector<HTMLElement>('button, [tabindex]')
    trigger?.focus()
  }
}

function selectItem(item: DropdownItem) {
  open.value = false
  item.onSelect()
}

function handleDocumentPointerDown(event: PointerEvent) {
  if (!open.value) return
  if (rootRef.value?.contains(event.target as Node)) return
  close()
}

function handleMenuKeydown(event: KeyboardEvent) {
  if (!open.value) return

  if (event.key === 'Escape') {
    event.preventDefault()
    event.stopPropagation()
    close(true)
    return
  }

  if (event.key === 'ArrowDown') {
    event.preventDefault()
    activeIndex.value = (activeIndex.value + 1) % props.items.length
    focusActiveItem()
    return
  }

  if (event.key === 'ArrowUp') {
    event.preventDefault()
    activeIndex.value = (activeIndex.value - 1 + props.items.length) % props.items.length
    focusActiveItem()
    return
  }

  if (event.key === 'Tab') {
    close()
  }
}

function focusActiveItem() {
  const buttons = menuRef.value?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')
  buttons?.[activeIndex.value]?.focus()
}

watch(open, async (isOpen) => {
  if (!isOpen) return
  activeIndex.value = 0
  await nextTick()
  focusActiveItem()
})

onMounted(() => {
  document.addEventListener('pointerdown', handleDocumentPointerDown)
})

onBeforeUnmount(() => {
  document.removeEventListener('pointerdown', handleDocumentPointerDown)
})
</script>

<template>
  <div ref="rootRef" class="ui-dropdown">
    <div class="ui-dropdown-trigger" :aria-expanded="open" aria-haspopup="menu" @click="toggle">
      <slot />
    </div>

    <div
      v-if="open"
      ref="menuRef"
      class="ui-dropdown-menu"
      :class="`is-${side}`"
      role="menu"
      @keydown="handleMenuKeydown"
    >
      <button
        v-for="(item, index) in items"
        :key="item.label"
        type="button"
        role="menuitem"
        class="ui-dropdown-item"
        :tabindex="index === activeIndex ? 0 : -1"
        @mouseenter="activeIndex = index"
        @click="selectItem(item)"
      >
        <Icon v-if="item.icon" :name="item.icon" class="ui-dropdown-icon" aria-hidden="true" />
        <span>{{ item.label }}</span>
      </button>
    </div>
  </div>
</template>

<style scoped>
.ui-dropdown {
  position: relative;
  display: inline-flex;
}

.ui-dropdown-trigger {
  display: inline-flex;
}

.ui-dropdown-menu {
  position: absolute;
  left: 0;
  z-index: 40;
  display: flex;
  min-width: 176px;
  flex-direction: column;
  padding: 4px;
  border: 2px solid var(--ink-dark);
  background: var(--paper);
  box-shadow: 4px 4px 0 var(--orange-deep);
  font-family: var(--font-body);
}

.ui-dropdown-menu.is-bottom {
  top: calc(100% + 8px);
}

.ui-dropdown-menu.is-top {
  bottom: calc(100% + 8px);
}

.ui-dropdown-item {
  display: flex;
  width: 100%;
  align-items: center;
  gap: 10px;
  padding: 8px 10px;
  border: 0;
  background: transparent;
  color: var(--ink-dark);
  font-size: 14px;
  font-weight: 600;
  line-height: 18px;
  text-align: left;
  cursor: pointer;
}

.ui-dropdown-item:hover,
.ui-dropdown-item:focus-visible {
  background: rgb(11 10 9 / 10%);
  outline: none;
}

.ui-dropdown-icon {
  flex: none;
  width: 16px;
  height: 16px;
  color: var(--ink-dark);
}
</style>
