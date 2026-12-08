<script setup lang="ts">
import { defineAsyncComponent } from 'vue'
import { useI18n } from '~/composables/use_i18n'
import FanzinesLayout from '~/layouts/fanzines.vue'
import SeoHead from '~/components/seo_head.vue'
import LocalizedLink from '~/components/localized_link.vue'
import ClientOnly from '~/components/ui/client_only.vue'
import EditorBrand from '~/components/zine/editor_brand.vue'

defineOptions({ layout: FanzinesLayout })

const ZineEditor = defineAsyncComponent(() => import('~/components/zine/zine_editor.vue'))

const { t } = useI18n()
</script>

<template>
  <SeoHead
    path="/editor"
    :title="t('editorPage.seo.title')"
    :social-title="`${t('editorPage.seo.title')} | Fanzines`"
    :description="t('editorPage.seo.description')"
    :image-alt="t('editorPage.seo.imageAlt')"
  >
    <link
      head-key="editor-fonts"
      rel="stylesheet"
      href="https://fonts.googleapis.com/css2?family=Bangers&family=Caveat:wght@400;700&family=Coming+Soon&family=EB+Garamond:ital,wght@0,400;0,700;1,400&family=Henny+Penny&family=IBM+Plex+Mono:ital,wght@0,400;0,700;1,400&family=Mountains+of+Christmas:wght@400;700&family=Newsreader:ital,wght@0,400;0,700;1,400&family=Permanent+Marker&family=Playfair+Display:ital,wght@0,400;0,700;1,400&family=Space+Grotesk:wght@400;700&family=Syne:wght@400;700&family=Syne+Mono&display=swap"
    />
  </SeoHead>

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
              <LocalizedLink to="home">{{ t('editorPage.howItWorks') }}</LocalizedLink>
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
