<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, useId, watch } from 'vue'
import type { CSSProperties } from 'vue'
import { useI18n } from '~/composables/use_i18n'
import { FONT_OPTIONS, type FontOption } from '~/types/zine'
import { ZINE_FONTS, ZINE_FONT_GROUPS, getFontCssStack } from '~/utils/zine_fonts'
import Icon from '~/components/ui/icon.vue'

const VIEWPORT_PAD = 8
const OFFSET = 4
const MAX_MENU_HEIGHT = 440

const model = defineModel<FontOption>({ required: true })

defineProps<{
  label: string
}>()

const { t } = useI18n()
const id = useId()
const listboxId = `${id}-listbox`

const open = ref(false)
const triggerRef = ref<HTMLButtonElement | null>(null)
const menuRef = ref<HTMLElement | null>(null)
const activeIndex = ref(0)
const menuStyle = ref<CSSProperties>({})

const activeCategoryLabel = computed(() =>
  t(`editor.inspector.fontCategories.${ZINE_FONTS[model.value].category}`)
)

function getOptionElements(): HTMLButtonElement[] {
  return Array.from(menuRef.value?.querySelectorAll<HTMLButtonElement>('[role="option"]') ?? [])
}

function updatePosition() {
  const trigger = triggerRef.value
  const menu = menuRef.value
  if (!trigger || !menu) return

  const rect = trigger.getBoundingClientRect()
  const spaceBelow = window.innerHeight - rect.bottom - OFFSET - VIEWPORT_PAD
  const spaceAbove = rect.top - OFFSET - VIEWPORT_PAD
  const openAbove = spaceBelow < 220 && spaceAbove > spaceBelow
  const available = Math.max(120, Math.min(MAX_MENU_HEIGHT, openAbove ? spaceAbove : spaceBelow))
  const width = Math.round(rect.width)
  const left = Math.round(
    Math.min(
      Math.max(VIEWPORT_PAD, rect.left),
      Math.max(VIEWPORT_PAD, window.innerWidth - width - VIEWPORT_PAD)
    )
  )

  if (openAbove) {
    const bottom = Math.round(window.innerHeight - rect.top + OFFSET)
    menuStyle.value = {
      left: `${left}px`,
      bottom: `${bottom}px`,
      width: `${width}px`,
      maxHeight: `${Math.round(available)}px`,
    }
    return
  }

  const top = Math.round(rect.bottom + OFFSET)
  menuStyle.value = {
    left: `${left}px`,
    top: `${top}px`,
    width: `${width}px`,
    maxHeight: `${Math.round(available)}px`,
  }
}

function toggle() {
  open.value = !open.value
}

function close(restoreFocus = false) {
  if (!open.value) return
  open.value = false
  if (!restoreFocus) return
  triggerRef.value?.focus()
}

function selectFont(family: FontOption) {
  if (family !== model.value) {
    model.value = family
  }
  close(true)
}

function focusOption(index: number) {
  const options = getOptionElements()
  if (options.length === 0) return

  const clamped = ((index % options.length) + options.length) % options.length
  activeIndex.value = clamped
  const option = options[clamped]
  option?.focus()
  option?.scrollIntoView({ block: 'nearest' })
}

function handleTriggerKeydown(event: KeyboardEvent) {
  if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
  event.preventDefault()
  open.value = true
}

function handleMenuKeydown(event: KeyboardEvent) {
  if (!open.value) return

  if (event.key === 'ArrowDown') {
    event.preventDefault()
    focusOption(activeIndex.value + 1)
    return
  }

  if (event.key === 'ArrowUp') {
    event.preventDefault()
    focusOption(activeIndex.value - 1)
    return
  }

  if (event.key === 'Home') {
    event.preventDefault()
    focusOption(0)
    return
  }

  if (event.key === 'End') {
    event.preventDefault()
    focusOption(FONT_OPTIONS.length - 1)
    return
  }

  if (event.key === 'Tab') {
    close()
  }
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

function handleViewportChange() {
  if (!open.value) return
  updatePosition()
}

watch(open, async (isOpen) => {
  if (typeof window === 'undefined') return

  if (!isOpen) {
    window.removeEventListener('keydown', handleWindowKeydown, true)
    window.removeEventListener('resize', handleViewportChange)
    window.removeEventListener('scroll', handleViewportChange, true)
    return
  }

  const selectedIndex = FONT_OPTIONS.indexOf(model.value)
  activeIndex.value = selectedIndex >= 0 ? selectedIndex : 0
  window.addEventListener('keydown', handleWindowKeydown, true)
  window.addEventListener('resize', handleViewportChange)
  window.addEventListener('scroll', handleViewportChange, true)
  await nextTick()
  updatePosition()
  focusOption(activeIndex.value)
})

onMounted(() => {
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
  <div class="font-picker">
    <button
      ref="triggerRef"
      type="button"
      class="trigger"
      :class="{ 'is-open': open }"
      aria-haspopup="listbox"
      :aria-expanded="open"
      :aria-controls="listboxId"
      :aria-label="`${label}: ${model}`"
      @click="toggle"
      @keydown="handleTriggerKeydown"
    >
      <span class="trigger-main">
        <span class="trigger-name" :style="{ fontFamily: getFontCssStack(model) }">
          {{ model }}
        </span>
        <span class="trigger-category">{{ activeCategoryLabel }}</span>
      </span>
      <Icon name="i-lucide-chevron-down" class="trigger-caret" aria-hidden="true" />
    </button>

    <Teleport v-if="open" to="body">
      <div
        :id="listboxId"
        ref="menuRef"
        class="font-picker-menu ed-light ed-scroll"
        data-text-edit-keep-open
        :style="menuStyle"
        role="listbox"
        :aria-label="label"
        @keydown="handleMenuKeydown"
      >
        <div
          v-for="group in ZINE_FONT_GROUPS"
          :key="group.category"
          class="font-picker-group"
          role="group"
          :aria-labelledby="`${id}-cat-${group.category}`"
        >
          <span :id="`${id}-cat-${group.category}`" class="font-picker-category">
            {{ t(`editor.inspector.fontCategories.${group.category}`) }}
          </span>
          <button
            v-for="font in group.fonts"
            :key="font.family"
            type="button"
            role="option"
            class="font-picker-option"
            :class="{ 'is-active': model === font.family }"
            :aria-selected="model === font.family"
            :tabindex="FONT_OPTIONS.indexOf(font.family) === activeIndex ? 0 : -1"
            :style="{ fontFamily: getFontCssStack(font.family) }"
            @mouseenter="activeIndex = FONT_OPTIONS.indexOf(font.family)"
            @click="selectFont(font.family)"
          >
            <span class="font-picker-name">{{ font.family }}</span>
            <Icon v-if="model === font.family" name="i-lucide-check" aria-hidden="true" />
          </button>
        </div>
      </div>
    </Teleport>
  </div>
</template>

<style scoped>
.font-picker {
  position: relative;
}

.trigger {
  display: flex;
  width: 100%;
  min-height: 40px;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 4px 10px;
  border: 1px solid var(--mc-line);
  border-radius: 4px;
  background: var(--mc-bg);
  color: var(--mc-ink);
  text-align: left;
  cursor: pointer;
  transition: border-color 160ms ease;
}

.trigger:hover,
.trigger.is-open {
  border-color: var(--mc-ink);
}

.trigger-main {
  display: flex;
  min-width: 0;
  flex: 1;
  flex-wrap: wrap;
  align-items: baseline;
  justify-content: space-between;
  gap: 2px 8px;
}

.trigger-name {
  min-width: 0;
  overflow: hidden;
  font-size: 15px;
  line-height: 1.15;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.trigger-category {
  color: var(--mc-muted);
  font-family: var(--mc-font-mono);
  font-size: 12px;
  font-weight: 500;
  line-height: 14px;
}

.trigger-caret {
  flex: none;
  width: 15px;
  height: 15px;
  color: var(--mc-muted);
  transition: transform 160ms ease;
}

.trigger.is-open .trigger-caret {
  transform: rotate(180deg);
}
</style>

<style>
.font-picker-menu {
  position: fixed;
  z-index: 70;
  display: flex;
  flex-direction: column;
  gap: 8px;
  overflow-y: auto;
  padding: 6px;
  border: 1px solid var(--mc-line);
  border-radius: 6px;
  background: var(--mc-bg);
  box-shadow: 0 12px 32px rgb(21 23 22 / 14%);
  color: var(--mc-ink);
  font-family: var(--mc-font-ui);
}

.font-picker-group {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.font-picker-category {
  padding: 4px 8px 2px;
  color: var(--mc-muted);
  font-family: var(--mc-font-mono);
  font-size: 12px;
  font-weight: 500;
  letter-spacing: 0.06em;
  line-height: 14px;
  text-transform: uppercase;
}

.font-picker-option {
  display: flex;
  width: 100%;
  flex: none;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  height: 32px;
  padding: 0 8px;
  border: 1px solid transparent;
  border-radius: 4px;
  background: transparent;
  color: var(--mc-ink);
  font-size: 15px;
  line-height: 1;
  text-align: left;
  cursor: pointer;
}

.font-picker-option:hover,
.font-picker-option:focus-visible {
  background: var(--mc-surface);
  outline: none;
}

.font-picker-option:focus-visible {
  border-color: var(--mc-ink);
}

.font-picker-option.is-active {
  border-color: var(--mc-line);
  background: var(--mc-surface);
  font-weight: 600;
}

.font-picker-name {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.font-picker-option .iconify {
  flex: none;
  width: 15px;
  height: 15px;
  color: var(--mc-accent);
}
</style>
