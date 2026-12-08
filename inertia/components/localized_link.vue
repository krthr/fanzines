<script setup lang="ts">
import { computed } from 'vue'
import { Link } from '@adonisjs/inertia/vue'
import { useI18n } from '~/composables/use_i18n'

const props = defineProps<{
  to: 'home' | 'editor' | 'login' | 'signup' | 'privacy' | 'terms'
  locale?: string
}>()

const { locale: activeLocale, locales, currentLocale } = useI18n()

const resolvedLocale = computed(() =>
  props.locale ? locales.value.find((item) => item.code === props.locale) : currentLocale.value
)
const targetCode = computed(() => resolvedLocale.value?.code ?? props.locale ?? activeLocale.value)
const isDefaultLocale = computed(() => resolvedLocale.value?.isDefault ?? false)
</script>

<template>
  <Link v-if="to === 'home' && isDefaultLocale" route="home">
    <slot />
  </Link>
  <Link v-else-if="to === 'home'" route="localized.home" :params="{ locale: targetCode }">
    <slot />
  </Link>
  <Link v-else-if="to === 'editor' && isDefaultLocale" route="editor">
    <slot />
  </Link>
  <Link v-else-if="to === 'editor'" route="localized.editor" :params="{ locale: targetCode }">
    <slot />
  </Link>
  <Link v-else-if="to === 'privacy' && isDefaultLocale" route="privacy">
    <slot />
  </Link>
  <Link v-else-if="to === 'privacy'" route="localized.privacy" :params="{ locale: targetCode }">
    <slot />
  </Link>
  <Link v-else-if="to === 'terms' && isDefaultLocale" route="terms">
    <slot />
  </Link>
  <Link v-else-if="to === 'terms'" route="localized.terms" :params="{ locale: targetCode }">
    <slot />
  </Link>
  <Link v-else-if="to === 'login' && isDefaultLocale" route="sessions.create">
    <slot />
  </Link>
  <Link
    v-else-if="to === 'login'"
    route="localized.sessions.create"
    :params="{ locale: targetCode }"
  >
    <slot />
  </Link>
  <Link v-else-if="isDefaultLocale" route="accounts.create">
    <slot />
  </Link>
  <Link v-else route="localized.accounts.create" :params="{ locale: targetCode }">
    <slot />
  </Link>
</template>
