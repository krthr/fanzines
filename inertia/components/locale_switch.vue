<script setup lang="ts">
import { computed } from 'vue'
import { usePage } from '@inertiajs/vue3'
import { Link } from '@adonisjs/inertia/vue'
import { useI18n } from '~/composables/use_i18n'
import DropdownMenu from '~/components/ui/dropdown_menu.vue'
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

const currentTarget = computed<'editor' | 'login' | 'signup' | 'privacy' | 'terms' | 'home'>(() => {
  if (page.component === 'editor') return 'editor'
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
      <template v-for="item in locales" :key="item.code">
        <Link
          v-if="currentTarget === 'editor' && item.isDefault"
          route="editor"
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
        </Link>
        <Link
          v-else-if="currentTarget === 'editor'"
          route="localized.editor"
          :params="{ locale: item.code }"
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
        </Link>
        <Link
          v-else-if="currentTarget === 'login' && item.isDefault"
          route="sessions.create"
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
        </Link>
        <Link
          v-else-if="currentTarget === 'login'"
          route="localized.sessions.create"
          :params="{ locale: item.code }"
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
        </Link>
        <Link
          v-else-if="currentTarget === 'signup' && item.isDefault"
          route="accounts.create"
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
        </Link>
        <Link
          v-else-if="currentTarget === 'signup'"
          route="localized.accounts.create"
          :params="{ locale: item.code }"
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
        </Link>
        <Link
          v-else-if="currentTarget === 'privacy' && item.isDefault"
          route="privacy"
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
        </Link>
        <Link
          v-else-if="currentTarget === 'privacy'"
          route="localized.privacy"
          :params="{ locale: item.code }"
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
        </Link>
        <Link
          v-else-if="currentTarget === 'terms' && item.isDefault"
          route="terms"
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
        </Link>
        <Link
          v-else-if="currentTarget === 'terms'"
          route="localized.terms"
          :params="{ locale: item.code }"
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
        </Link>
        <Link
          v-else-if="item.isDefault"
          route="home"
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
        </Link>
        <Link
          v-else
          route="localized.home"
          :params="{ locale: item.code }"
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
        </Link>
      </template>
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
