<script setup lang="ts">
import { computed } from 'vue'
import { usePage } from '@inertiajs/vue3'
import { useRouter } from '@adonisjs/inertia/vue'
import { useI18n } from '~/composables/use_i18n'
import DropdownMenu, { type DropdownItem } from '~/components/ui/dropdown_menu.vue'
import Icon from '~/components/ui/icon.vue'

const props = withDefaults(
  defineProps<{
    // The short language code ("ES") instead of its full name, for bars that are short of room.
    short?: boolean
    side?: 'top' | 'bottom'
  }>(),
  {
    short: false,
    side: 'bottom',
  }
)

const { locale, locales, currentLocale, t } = useI18n()
const page = usePage()
const router = useRouter()

const isEditor = computed(() => page.component === 'editor')

const triggerLabel = computed(() => {
  if (!currentLocale.value) return ''
  return props.short ? currentLocale.value.shortName : currentLocale.value.name
})

const triggerAriaLabel = computed(() => {
  const name = currentLocale.value?.name
  return name ? `${t('app.languageLabel')}: ${name}` : t('app.languageLabel')
})

const items = computed<DropdownItem[]>(() =>
  locales.value.map((item) => ({
    label: item.name,
    lang: item.language,
    active: item.code === locale.value,
    onSelect: () => {
      if (item.code === locale.value) return

      if (item.isDefault) {
        router.visit({ route: isEditor.value ? 'editor' : 'home' })
        return
      }

      router.visit({
        route: isEditor.value ? 'localized.editor' : 'localized.home',
        routeParams: { locale: item.code },
      })
    },
  }))
)
</script>

<template>
  <DropdownMenu v-if="currentLocale" :items="items" :side="props.side">
    <button
      type="button"
      class="locale-trigger"
      :aria-label="triggerAriaLabel"
      :title="props.short ? currentLocale.name : undefined"
    >
      <span>{{ triggerLabel }}</span>
      <Icon name="i-lucide-chevron-down" class="locale-caret" aria-hidden="true" />
    </button>
  </DropdownMenu>
</template>

<style scoped>
.locale-trigger {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 0;
  border: 0;
  background: transparent;
  color: inherit;
  cursor: pointer;
  transition: color 180ms ease;
}

.locale-trigger:hover {
  color: var(--ink);
}

.locale-trigger:focus-visible {
  outline: 2px solid var(--acid);
  outline-offset: 4px;
}

.locale-caret {
  width: 14px;
  height: 14px;
}
</style>
