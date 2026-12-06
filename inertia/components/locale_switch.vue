<script setup lang="ts">
import { computed } from 'vue'
import { usePage } from '@inertiajs/vue3'
import { Link } from '@adonisjs/inertia/vue'
import { useI18n } from 'vue-i18n'
import { LOCALES } from '~/i18n'

// A link to the page you are on in the other language. With two locales a menu would
// hold a single option, so the link is named after the language it leads to.
const props = defineProps<{
  // The language code ("EN") instead of its name, for bars that are short of room.
  short?: boolean
}>()

const { locale } = useI18n()
const page = usePage()

const other = computed(() => LOCALES.find((item) => item.code !== locale.value))
const isEditor = computed(() => page.component === 'editor')
const isEnglish = computed(() => locale.value === 'en')
const label = computed(() => {
  if (!other.value) return ''
  return props.short ? other.value.code.toUpperCase() : other.value.name
})
</script>

<template>
  <template v-if="other">
    <Link
      v-if="isEditor && isEnglish"
      route="editor"
      :hreflang="other.language"
      :lang="other.language"
      :aria-label="short ? other.name : undefined"
      :title="short ? other.name : undefined"
    >
      {{ label }}
    </Link>
    <Link
      v-else-if="isEditor"
      route="en.editor"
      :hreflang="other.language"
      :lang="other.language"
      :aria-label="short ? other.name : undefined"
      :title="short ? other.name : undefined"
    >
      {{ label }}
    </Link>
    <Link
      v-else-if="isEnglish"
      route="home"
      :hreflang="other.language"
      :lang="other.language"
      :aria-label="short ? other.name : undefined"
      :title="short ? other.name : undefined"
    >
      {{ label }}
    </Link>
    <Link
      v-else
      route="en.home"
      :hreflang="other.language"
      :lang="other.language"
      :aria-label="short ? other.name : undefined"
      :title="short ? other.name : undefined"
    >
      {{ label }}
    </Link>
  </template>
</template>
