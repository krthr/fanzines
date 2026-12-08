<script setup lang="ts">
import { Link } from '@adonisjs/inertia/vue'
import { useI18n } from '~/composables/use_i18n'

defineProps<{
  to: 'home' | 'editor' | 'login' | 'signup' | 'privacy' | 'terms'
}>()

const { locale, currentLocale } = useI18n()
</script>

<template>
  <Link v-if="to === 'home' && currentLocale?.isDefault" route="home">
    <slot />
  </Link>
  <Link v-else-if="to === 'home'" route="localized.home" :params="{ locale }">
    <slot />
  </Link>
  <Link v-else-if="to === 'editor' && currentLocale?.isDefault" route="editor">
    <slot />
  </Link>
  <Link v-else-if="to === 'editor'" route="localized.editor" :params="{ locale }">
    <slot />
  </Link>
  <Link v-else-if="to === 'privacy' && currentLocale?.isDefault" route="privacy">
    <slot />
  </Link>
  <Link v-else-if="to === 'privacy'" route="localized.privacy" :params="{ locale }">
    <slot />
  </Link>
  <Link v-else-if="to === 'terms' && currentLocale?.isDefault" route="terms">
    <slot />
  </Link>
  <Link v-else-if="to === 'terms'" route="localized.terms" :params="{ locale }">
    <slot />
  </Link>
  <Link v-else-if="to === 'login' && currentLocale?.isDefault" route="sessions.create">
    <slot />
  </Link>
  <Link v-else-if="to === 'login'" route="localized.sessions.create" :params="{ locale }">
    <slot />
  </Link>
  <Link v-else-if="currentLocale?.isDefault" route="accounts.create">
    <slot />
  </Link>
  <Link v-else route="localized.accounts.create" :params="{ locale }">
    <slot />
  </Link>
</template>
