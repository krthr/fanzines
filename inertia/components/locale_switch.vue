<script setup lang="ts">
import { computed } from 'vue'
import { usePage } from '@inertiajs/vue3'
import { useI18n } from '~/composables/use_i18n'
import { useAuthPlan } from '~/composables/use_auth_plan'
import DropdownMenu from '~/components/ui/dropdown_menu.vue'
import LocalizedLink from '~/components/localized_link.vue'
import Icon from '~/components/ui/icon.vue'

const props = withDefaults(
  defineProps<{
    // The short language code ("ES") instead of its full name, for bars that are short of room.
    short?: boolean
    side?: 'top' | 'bottom'
    variant?: 'dropdown' | 'inline' | 'menu'
  }>(),
  {
    short: false,
    side: 'bottom',
    variant: 'dropdown',
  }
)

const emit = defineEmits<{ select: [] }>()
const { locale, locales, currentLocale, t } = useI18n()
const page = usePage()
const authPlan = useAuthPlan()

const currentTarget = computed<
  | 'editor'
  | 'zines'
  | 'templates'
  | 'guide'
  | 'pro'
  | 'login'
  | 'signup'
  | 'privacy'
  | 'terms'
  | 'home'
>(() => {
  if (page.component === 'zines/index') return 'zines'
  if (page.component === 'editor') return 'editor'
  if (page.component === 'templates') return 'templates'
  if (page.component === 'guide') return 'guide'
  if (page.component === 'pro') return 'pro'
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
    'role': props.variant === 'inline' ? undefined : 'menuitem',
    'hreflang': item.language,
    'lang': item.language,
    'aria-current': item.code === locale.value ? 'page' : undefined,
  }
}
</script>

<template>
  <component
    :is="variant === 'inline' ? 'nav' : 'div'"
    v-if="currentLocale && variant !== 'dropdown'"
    :role="variant === 'menu' ? 'group' : undefined"
    :class="{ 'locale-inline': variant === 'inline' }"
    :aria-label="t('app.languageLabel')"
  >
    <p v-if="variant === 'menu'" class="locale-label">{{ t('app.languageLabel') }}</p>
    <LocalizedLink
      v-for="item in locales"
      :key="item.code"
      :to="currentTarget"
      :qs="authPlan"
      :locale="item.code"
      :class="[
        variant === 'menu' ? 'ui-dropdown-item' : 'locale-inline-link',
        { 'is-active': item.code === locale },
      ]"
      v-bind="linkAttrs(item)"
      @click="emit('select')"
    >
      {{ props.short ? item.shortName : item.name }}
    </LocalizedLink>
  </component>

  <DropdownMenu v-else-if="currentLocale" :side="side">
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
        :qs="authPlan"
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
  justify-content: center;
  min-width: var(--mc-control-target);
  min-height: var(--mc-control-target);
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

.locale-label {
  margin: 0;
  padding: 10px 10px 0;
  border-top: 1px solid var(--mc-line);
  color: var(--mc-muted);
  font-size: 13px;
}

.locale-inline {
  display: inline-flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 14px;
}

.locale-inline-link {
  display: inline-flex;
  min-height: var(--mc-control-target);
  align-items: center;
  color: inherit;
  transition: color 160ms ease;
}

.locale-inline-link:hover {
  color: var(--mc-ink);
}

.locale-inline-link.is-active {
  color: var(--mc-ink);
  font-weight: 600;
}

.locale-inline-link:focus-visible {
  outline: 2px solid var(--mc-accent);
  outline-offset: 3px;
  border-radius: 2px;
}

@media (max-width: 760px) {
  .locale-trigger {
    padding-inline: 6px;
  }

  .locale-inline {
    gap: 2px 14px;
  }
}
</style>
