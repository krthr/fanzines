<script setup lang="ts">
import { computed } from 'vue'
import { usePage } from '@inertiajs/vue3'
import { useI18n } from '~/composables/use_i18n'
import DropdownMenu from '~/components/ui/dropdown_menu.vue'
import LocalizedLink from '~/components/localized_link.vue'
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

const currentTarget = computed<
  'editor' | 'templates' | 'login' | 'signup' | 'privacy' | 'terms' | 'home'
>(() => {
  if (page.component === 'editor') return 'editor'
  if (page.component === 'templates') return 'templates'
  if (page.component === 'auth/login') return 'login'
  if (page.component === 'auth/signup') return 'signup'
  if (page.component === 'legal/privacy') return 'privacy'
  if (page.component === 'legal/terms') return 'terms'
  return 'home'
})

const triggerLabel = computed(() => {
  if (!currentLocale.value) return ''
  return props.short ? currentLocale.value.shortName : currentLocale.value.name
})

const triggerAriaLabel = computed(() => {
  const name = currentLocale.value?.name
  return name ? `${t('app.languageLabel')}: ${name}` : t('app.languageLabel')
})

function linkAttrs(item: { code: string; language: string }) {
  return {
    'role': 'menuitem',
    'hreflang': item.language,
    'lang': item.language,
    'aria-current': item.code === locale.value ? 'page' : undefined,
  }
}
</script>

<template>
  <DropdownMenu v-if="currentLocale" :side="props.side">
    <button
      type="button"
      class="locale-trigger"
      :aria-label="triggerAriaLabel"
      :title="props.short ? currentLocale.name : undefined"
    >
      <span>{{ triggerLabel }}</span>
      <Icon name="i-lucide-chevron-down" class="locale-caret" aria-hidden="true" />
    </button>

    <template #menu="{ close }">
      <LocalizedLink
        v-for="item in locales"
        :key="item.code"
        :to="currentTarget"
        :locale="item.code"
        class="ui-dropdown-item"
        :class="{ 'is-active': item.code === locale }"
        v-bind="linkAttrs(item)"
        @click="close"
      >
        <span>{{ item.name }}</span>
        <Icon
          v-if="item.code === locale"
          name="i-lucide-check"
          class="ui-dropdown-check"
          aria-hidden="true"
        />
      </LocalizedLink>
    </template>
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
  color: var(--mc-ink);
}

.locale-trigger:focus-visible {
  outline: 2px solid var(--mc-accent);
  outline-offset: 3px;
  border-radius: 2px;
}

.locale-caret {
  width: 14px;
  height: 14px;
}
</style>
