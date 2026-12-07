<script setup lang="ts">
import { Link } from '@adonisjs/inertia/vue'
import { useI18n } from '~/composables/use_i18n'

defineProps<{
  to: 'home' | 'editor'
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
  <Link v-else-if="currentLocale?.isDefault" route="editor">
    <slot />
  </Link>
  <Link v-else route="localized.editor" :params="{ locale }">
    <slot />
  </Link>
</template>
