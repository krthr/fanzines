<script setup lang="ts">
import { computed } from 'vue'
import { Head } from '@inertiajs/vue3'
import { useI18n } from '~/composables/use_i18n'
import { useLocalizedImage } from '~/composables/use_localized_image'
import { getLocaleMeta } from '~/i18n'

const props = defineProps<{
  path: '/' | '/editor'
  title: string
  socialTitle: string
  description: string
  socialDescription?: string
  imageAlt: string
}>()

const SITE_URL = 'https://fanzines.app'

const { locale, isEnglish } = useI18n()
const localizedImage = useLocalizedImage()

const esUrl = computed(() => `${SITE_URL}${props.path}`)
const enUrl = computed(() =>
  props.path === '/' ? `${SITE_URL}/en` : `${SITE_URL}/en${props.path}`
)
const canonicalUrl = computed(() => (isEnglish.value ? enUrl.value : esUrl.value))
const ogLocale = computed(() => getLocaleMeta(locale.value).language.replace('-', '_'))
const ogAlternateLocale = computed(() => (isEnglish.value ? 'es_CO' : 'en_US'))
const ogDescription = computed(() => props.socialDescription ?? props.description)
const socialImage = computed(() => localizedImage(`${SITE_URL}/images/og-fanzines.webp`))
</script>

<template>
  <Head :title="title">
    <meta name="description" :content="description" />
    <meta name="robots" content="index, follow" />
    <link rel="canonical" :href="canonicalUrl" />
    <link rel="alternate" hreflang="es" :href="esUrl" />
    <link rel="alternate" hreflang="es-CO" :href="esUrl" />
    <link rel="alternate" hreflang="en" :href="enUrl" />
    <link rel="alternate" hreflang="en-US" :href="enUrl" />
    <link rel="alternate" hreflang="x-default" :href="esUrl" />
    <slot />
    <meta property="og:title" :content="socialTitle" />
    <meta property="og:description" :content="ogDescription" />
    <meta property="og:type" content="website" />
    <meta property="og:site_name" content="Fanzines" />
    <meta property="og:url" :content="canonicalUrl" />
    <meta property="og:locale" :content="ogLocale" />
    <meta property="og:locale:alternate" :content="ogAlternateLocale" />
    <meta property="og:image" :content="socialImage" />
    <meta property="og:image:alt" :content="imageAlt" />
    <meta name="twitter:card" content="summary_large_image" />
    <meta name="twitter:title" :content="socialTitle" />
    <meta name="twitter:description" :content="ogDescription" />
    <meta name="twitter:image" :content="socialImage" />
  </Head>
</template>
