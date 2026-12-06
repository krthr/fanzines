<script setup lang="ts">
import { Link } from '@adonisjs/inertia/vue'
import { useI18n } from '~/composables/use_i18n'

defineProps<{
  to: 'home' | 'editor'
}>()

const { isEnglish } = useI18n()
</script>

<template>
  <Link v-if="to === 'home' && isEnglish" route="en.home">
    <slot />
  </Link>
  <Link v-else-if="to === 'home'" route="home">
    <slot />
  </Link>
  <Link v-else-if="isEnglish" route="en.editor">
    <slot />
  </Link>
  <Link v-else route="editor">
    <slot />
  </Link>
</template>
