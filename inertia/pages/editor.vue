<script setup lang="ts">
import { computed, defineAsyncComponent } from 'vue'
import { Head } from '@inertiajs/vue3'
import { Link } from '@adonisjs/inertia/vue'
import { useI18n } from '~/composables/use_i18n'
import FanzinesLayout from '~/layouts/fanzines.vue'
import ClientOnly from '~/components/ui/client_only.vue'
import EditorBrand from '~/components/zine/editor_brand.vue'
import { useLocalizedImage } from '~/composables/use_localized_image'
import { getLocaleMeta, type AppLocale } from '~/i18n'

defineOptions({ layout: FanzinesLayout })

const ZineEditor = defineAsyncComponent(() => import('~/components/zine/zine_editor.vue'))

const SITE_URL = 'https://fanzines.app'

const { t, locale } = useI18n()
const localizedImage = useLocalizedImage()

const isEnglish = computed(() => locale.value === 'en')
const canonicalUrl = computed(() =>
  isEnglish.value ? `${SITE_URL}/en/editor` : `${SITE_URL}/editor`
)
const ogLocale = computed(() => getLocaleMeta(locale.value as AppLocale).language.replace('-', '_'))
const ogAlternateLocale = computed(() => (isEnglish.value ? 'es_CO' : 'en_US'))
const socialImage = computed(() => localizedImage(`${SITE_URL}/images/og-fanzines.webp`))
const socialTitle = computed(() => `${t('editorPage.seo.title')} | Fanzines`)
</script>

<template>
  <Head :title="t('editorPage.seo.title')">
    <meta name="description" :content="t('editorPage.seo.description')" />
    <meta name="robots" content="index, follow" />
    <link rel="canonical" :href="canonicalUrl" />
    <link rel="alternate" hreflang="es" :href="`${SITE_URL}/editor`" />
    <link rel="alternate" hreflang="es-CO" :href="`${SITE_URL}/editor`" />
    <link rel="alternate" hreflang="en" :href="`${SITE_URL}/en/editor`" />
    <link rel="alternate" hreflang="en-US" :href="`${SITE_URL}/en/editor`" />
    <link rel="alternate" hreflang="x-default" :href="`${SITE_URL}/editor`" />
    <meta property="og:title" :content="socialTitle" />
    <meta property="og:description" :content="t('editorPage.seo.description')" />
    <meta property="og:type" content="website" />
    <meta property="og:site_name" content="Fanzines" />
    <meta property="og:url" :content="canonicalUrl" />
    <meta property="og:locale" :content="ogLocale" />
    <meta property="og:locale:alternate" :content="ogAlternateLocale" />
    <meta property="og:image" :content="socialImage" />
    <meta property="og:image:alt" :content="t('editorPage.seo.imageAlt')" />
    <meta name="twitter:card" content="summary_large_image" />
    <meta name="twitter:title" :content="socialTitle" />
    <meta name="twitter:description" :content="t('editorPage.seo.description')" />
    <meta name="twitter:image" :content="socialImage" />
  </Head>

  <main class="editor-page">
    <ClientOnly>
      <ZineEditor />
      <template #fallback>
        <div>
          <header class="ed-topbar">
            <EditorBrand />
          </header>
          <section class="editor-loading">
            <p>{{ t('editorPage.seo.description') }} {{ t('editorPage.free') }}</p>
            <p class="editor-loading-meta">
              <span>{{ t('editorPage.loading') }}</span>
              <Link v-if="isEnglish" route="en.home">{{ t('editorPage.howItWorks') }}</Link>
              <Link v-else route="home">{{ t('editorPage.howItWorks') }}</Link>
            </p>
          </section>
        </div>
      </template>
    </ClientOnly>
  </main>
</template>

<style scoped>
.editor-page {
  min-width: 320px;
  min-height: 100dvh;
  background: var(--bg);
  color: var(--ink);
  font-family: var(--font-body);
}

.editor-loading {
  max-width: 40rem;
  padding: 20px;
  color: var(--muted);
  font-size: 15px;
  line-height: 1.5;
}

.editor-loading-meta {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 16px;
  margin-top: 12px;
  font-size: 14px;
}

.editor-loading-meta a {
  color: var(--acid);
  font-weight: 600;
  text-decoration: underline;
  text-underline-offset: 3px;
}

.editor-loading-meta a:focus-visible {
  outline: 2px solid var(--acid);
  outline-offset: 2px;
}

@media (max-width: 1023.98px) {
  .editor-loading {
    padding: 16px 12px;
  }
}
</style>
