<script setup lang="ts">
import { nextTick, onBeforeUnmount, onMounted, ref, watch, type CSSProperties } from 'vue'
import Icon from '~/components/ui/icon.vue'

export type DropdownItem = {
  label: string
  icon?: string
  onSelect: () => void
}

const props = withDefaults(
  defineProps<{
    items?: DropdownItem[]
    menuLabel?: string
    side?: 'top' | 'bottom'
  }>(),
  {
    items: () => [],
    menuLabel: undefined,
    side: 'bottom',
  }
)

const VIEWPORT_PAD = 8
const OFFSET = 8

const open = ref(false)
const triggerRef = ref<HTMLElement | null>(null)
const menuRef = ref<HTMLElement | null>(null)
const activeIndex = ref(0)
const menuStyle = ref<CSSProperties>({})

function getTriggerElement(): HTMLElement | null {
  return triggerRef.value?.querySelector<HTMLElement>('button, [tabindex]') ?? triggerRef.value
}

function getMenuItems(): HTMLElement[] {
  return Array.from(menuRef.value?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])
}

function syncTriggerAria() {
  const trigger = getTriggerElement()
  if (!trigger) return
  trigger.setAttribute('aria-haspopup', 'menu')
  trigger.setAttribute('aria-expanded', String(open.value))
}

function updatePosition() {
  const trigger = getTriggerElement()
  const menu = menuRef.value
  if (!trigger || !menu) return

  const triggerRect = trigger.getBoundingClientRect()
  const menuRect = menu.getBoundingClientRect()
  const maxLeft = Math.max(VIEWPORT_PAD, window.innerWidth - menuRect.width - VIEWPORT_PAD)
  const left = Math.min(Math.max(VIEWPORT_PAD, triggerRect.left), maxLeft)

  if (props.side === 'top') {
    const top = Math.max(VIEWPORT_PAD, triggerRect.top - menuRect.height - OFFSET)
    menuStyle.value = { left: `${Math.round(left)}px`, top: `${Math.round(top)}px` }
    return
  }

  const maxTop = Math.max(VIEWPORT_PAD, window.innerHeight - menuRect.height - VIEWPORT_PAD)
  const top = Math.min(triggerRect.bottom + OFFSET, maxTop)
  menuStyle.value = { left: `${Math.round(left)}px`, top: `${Math.round(top)}px` }
}

function toggle() {
  open.value = !open.value
}

function close(restoreFocus = false) {
  if (!open.value) return
  open.value = false
  if (!restoreFocus) return
  getTriggerElement()?.focus()
}

function selectItem(item: DropdownItem) {
  open.value = false
  item.onSelect()
}

function handleDocumentPointerDown(event: PointerEvent) {
  if (!open.value) return
  const target = event.target as Node | null
  if (target && (triggerRef.value?.contains(target) || menuRef.value?.contains(target))) return
  close()
}

function handleWindowKeydown(event: KeyboardEvent) {
  if (!open.value || event.key !== 'Escape') return
  event.preventDefault()
  event.stopPropagation()
  close(true)
}

function handleMenuKeydown(event: KeyboardEvent) {
  if (!open.value) return
  const menuItems = getMenuItems()
  if (menuItems.length === 0) return

  if (event.key === 'ArrowDown') {
    event.preventDefault()
    activeIndex.value = (activeIndex.value + 1) % menuItems.length
    menuItems[activeIndex.value]?.focus()
    return
  }

  if (event.key === 'ArrowUp') {
    event.preventDefault()
    activeIndex.value = (activeIndex.value - 1 + menuItems.length) % menuItems.length
    menuItems[activeIndex.value]?.focus()
    return
  }

  if (event.key === 'Tab') {
    close()
  }
}

function focusActiveItem() {
  getMenuItems()[activeIndex.value]?.focus()
}

function handleViewportChange() {
  if (!open.value) return
  updatePosition()
}

watch(open, async (isOpen) => {
  syncTriggerAria()
  if (typeof window === 'undefined') return

  if (!isOpen) {
    window.removeEventListener('keydown', handleWindowKeydown, true)
    window.removeEventListener('resize', handleViewportChange)
    window.removeEventListener('scroll', handleViewportChange, true)
    return
  }

  activeIndex.value = 0
  window.addEventListener('keydown', handleWindowKeydown, true)
  window.addEventListener('resize', handleViewportChange)
  window.addEventListener('scroll', handleViewportChange, true)
  await nextTick()
  updatePosition()
  focusActiveItem()
})

onMounted(() => {
  syncTriggerAria()
  document.addEventListener('pointerdown', handleDocumentPointerDown)
})

onBeforeUnmount(() => {
  document.removeEventListener('pointerdown', handleDocumentPointerDown)
  if (typeof window === 'undefined') return
  window.removeEventListener('keydown', handleWindowKeydown, true)
  window.removeEventListener('resize', handleViewportChange)
  window.removeEventListener('scroll', handleViewportChange, true)
})
</script>

<template>
  <div class="ui-dropdown">
    <div ref="triggerRef" class="ui-dropdown-trigger" @click="toggle">
      <slot />
    </div>

    <Teleport v-if="open" to="body">
      <div
        ref="menuRef"
        class="ui-dropdown-menu"
        :style="menuStyle"
        role="menu"
        :aria-label="menuLabel"
        @keydown="handleMenuKeydown"
      >
        <slot name="menu" :close="() => close()">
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
        </slot>
      </div>
    </Teleport>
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
</style>

<style>
.ui-dropdown-menu {
  position: fixed;
  z-index: 50;
  display: flex;
  min-width: 184px;
  flex-direction: column;
  gap: 2px;
  padding: 6px;
  border: 1px solid var(--mc-line);
  border-radius: 6px;
  background: var(--mc-bg);
  box-shadow:
    0 12px 28px rgb(21 23 22 / 14%),
    0 2px 6px rgb(21 23 22 / 6%);
  font-family: var(--mc-font-ui);
}

.ui-dropdown-item {
  display: flex;
  width: 100%;
  align-items: center;
  gap: 10px;
  padding: 8px 10px;
  border: 0;
  border-radius: 4px;
  background: transparent;
  color: var(--mc-ink);
  font-size: 14px;
  font-weight: 500;
  line-height: 18px;
  text-align: left;
  cursor: pointer;
  transition: background 140ms ease;
}

.ui-dropdown-item:hover,
.ui-dropdown-item:focus-visible {
  background: var(--mc-surface);
  outline: none;
}

.ui-dropdown-item.is-active {
  font-weight: 600;
}

.ui-dropdown-icon {
  flex: none;
  width: 16px;
  height: 16px;
  color: var(--mc-muted);
}

.ui-dropdown-check {
  flex: none;
  width: 15px;
  height: 15px;
  margin-left: auto;
  color: var(--mc-accent);
}

@media (max-width: 760px) {
  .ui-dropdown-item {
    min-height: 44px;
  }
}
</style>
