<script setup lang="ts">
import { nextTick, onBeforeUnmount, onMounted, ref, watch, type CSSProperties } from 'vue'
import Icon from '~/components/ui/icon.vue'

export type DropdownItem = {
  label: string
  icon?: string
  lang?: string
  active?: boolean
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
  if (restoreFocus) {
    getTriggerElement()?.focus()
  }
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
  if (!open.value || props.items.length === 0) return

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

function handleViewportChange() {
  if (open.value) updatePosition()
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
        @keydown="handleMenuKeydown"
      >
        <button
          v-for="(item, index) in items"
          :key="item.label"
          type="button"
          role="menuitem"
          class="ui-dropdown-item"
          :class="{ 'is-active': item.active }"
          :lang="item.lang"
          :aria-current="item.active ? 'true' : undefined"
          :tabindex="index === activeIndex ? 0 : -1"
          @mouseenter="activeIndex = index"
          @click="selectItem(item)"
        >
          <Icon v-if="item.icon" :name="item.icon" class="ui-dropdown-icon" aria-hidden="true" />
          <span>{{ item.label }}</span>
          <Icon
            v-if="item.active"
            name="i-lucide-check"
            class="ui-dropdown-check"
            aria-hidden="true"
          />
        </button>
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
  min-width: 176px;
  flex-direction: column;
  padding: 4px;
  border: 2px solid var(--ink-dark);
  background: var(--paper);
  box-shadow: 4px 4px 0 var(--orange-deep);
  font-family: var(--font-body);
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

.ui-dropdown-check {
  flex: none;
  width: 15px;
  height: 15px;
  margin-left: auto;
  color: var(--ink-dark);
}
</style>
