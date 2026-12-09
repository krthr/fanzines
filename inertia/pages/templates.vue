<script setup lang="ts">
import { computed, ref } from 'vue'
import { useI18n } from '~/composables/use_i18n'
import { useZineAnalytics } from '~/composables/use_zine_analytics'
import { useZinePageLabels } from '~/composables/use_zine_page_labels'
import FanzinesLayout from '~/layouts/fanzines.vue'
import SeoHead from '~/components/seo_head.vue'
import LocalizedLink from '~/components/localized_link.vue'
import LocaleSwitch from '~/components/locale_switch.vue'
import LayoutPreview from '~/components/zine/layout_preview.vue'
import Icon from '~/components/ui/icon.vue'
import { PAGE_IDS, type PageId, type PageTexture } from '~/types/zine'
import { PAPER_COLOR_NAMES } from '~/utils/page_background'
import { getPageLayout, type PageLayoutId } from '~/utils/page_layouts'
import { toLines } from '~/utils/text_lines'
import { EDITOR_FONTS_STYLESHEET_HREF } from '~/utils/zine_fonts'
import {
  ZINE_TEMPLATES,
  createBlankTemplateState,
  getTemplatePageStyles,
  getZineTemplate,
  type ZineTemplateId,
} from '~/utils/zine_templates'

defineOptions({ layout: FanzinesLayout })

type SpreadView = 'cover' | 'interior' | 'back'

const SPREAD_PAIRS: Record<SpreadView, readonly [PageId, PageId]> = {
  cover: ['front-cover', 'p1'],
  interior: ['p2', 'p3'],
  back: ['p6', 'back-cover'],
}

const SPREAD_TABS: ReadonlyArray<{ id: SpreadView; labelKey: string }> = [
  { id: 'cover', labelKey: 'templates.gallery.previewCover' },
  { id: 'interior', labelKey: 'templates.gallery.previewInterior' },
  { id: 'back', labelKey: 'templates.gallery.previewBack' },
]

const HERO_COVER_IDS: readonly ZineTemplateId[] = ['photo-zine', 'recipe-zine', 'manifesto']
const PRINT_STEPS = ['print', 'cut', 'fold'] as const
const PREVIEW_YEAR = new Date().getUTCFullYear()

const { t } = useI18n()
const { pageLabel, pageShortLabel } = useZinePageLabels()
const { trackZineEvent, trackZineException } = useZineAnalytics()

const activeSpreadByTemplate = ref<Record<string, SpreadView>>({})
const isDownloadingBlank = ref(false)
const blankDownloadError = ref('')

function activeSpreadFor(templateId: ZineTemplateId): SpreadView {
  return activeSpreadByTemplate.value[templateId] ?? 'cover'
}

function setSpreadFor(templateId: ZineTemplateId, view: SpreadView) {
  activeSpreadByTemplate.value = {
    ...activeSpreadByTemplate.value,
    [templateId]: view,
  }
}

function buildPreviewElements(layoutId: PageLayoutId) {
  const layout = getPageLayout(layoutId)
  if (!layout) return []

  return layout.build((key) => t(`editor.layouts.copy.${layoutId}.${key}`, { year: PREVIEW_YEAR }))
}

function describePaper(backgroundColor: string, texture: PageTexture): string {
  const colorKey =
    PAPER_COLOR_NAMES[backgroundColor.toLowerCase() as keyof typeof PAPER_COLOR_NAMES]
  const colorLabel = colorKey ? t(`editor.page.colors.${colorKey}`) : backgroundColor

  if (texture === 'none') {
    return colorLabel
  }

  return `${colorLabel} · ${t(`editor.page.textures.${texture}`)}`
}

const heroCovers = computed(() =>
  HERO_COVER_IDS.map((id) => {
    const template = getZineTemplate(id)!
    const coverStyle = getTemplatePageStyles(template)['front-cover']
    return {
      id: template.id,
      name: t(`editor.starters.items.${template.id}.name`),
      backgroundColor: coverStyle.backgroundColor,
      texture: coverStyle.texture,
      elements: buildPreviewElements(template.pages['front-cover']),
    }
  })
)

const starterCards = computed(() =>
  ZINE_TEMPLATES.map((template) => {
    const spreadView = activeSpreadFor(template.id)
    const [leftPageId, rightPageId] = SPREAD_PAIRS[spreadView]
    const pageStyles = getTemplatePageStyles(template)
    const leftStyle = pageStyles[leftPageId]
    const rightStyle = pageStyles[rightPageId]

    return {
      id: template.id,
      name: t(`editor.starters.items.${template.id}.name`),
      tagline: t(`editor.starters.items.${template.id}.tagline`),
      description: t(`templates.items.${template.id}.description`),
      bestFor: t(`templates.items.${template.id}.bestFor`),
      backgroundColor: template.pageStyle.backgroundColor,
      texture: template.pageStyle.texture,
      leftBackgroundColor: leftStyle.backgroundColor,
      leftTexture: leftStyle.texture,
      rightBackgroundColor: rightStyle.backgroundColor,
      rightTexture: rightStyle.texture,
      paperSummary: describePaper(template.pageStyle.backgroundColor, template.pageStyle.texture),
      spreadView,
      leftPageLabel: pageLabel(leftPageId),
      rightPageLabel: pageLabel(rightPageId),
      leftElements: buildPreviewElements(template.pages[leftPageId]),
      rightElements: buildPreviewElements(template.pages[rightPageId]),
    }
  })
)

// Mirrors IMPOSITION_SLOTS in utils/zine_layout.ts: top row prints upside down.
const sheetPanels = computed(() => [
  { label: '6', flipped: true },
  { label: '5', flipped: true },
  { label: '4', flipped: true },
  { label: '3', flipped: true },
  { label: pageShortLabel('back-cover'), word: true },
  { label: pageShortLabel('front-cover'), word: true, cover: true },
  { label: '1' },
  { label: '2' },
])

async function downloadBlankTemplate() {
  if (isDownloadingBlank.value) return

  isDownloadingBlank.value = true
  blankDownloadError.value = ''

  const startedAt = Date.now()
  trackZineEvent('zine_pdf_export_started', {
    surface: 'templates_page',
    input_method: 'blank_template',
    include_guides: true,
    safe_margins: true,
  })

  try {
    const labels = PAGE_IDS.reduce(
      (acc, pageId) => {
        acc[pageId] = pageLabel(pageId)
        return acc
      },
      {} as Record<PageId, string>
    )
    const blankState = createBlankTemplateState({
      labels,
      topHint: t('templates.printable.pdfPanelHint'),
    })
    const { exportZinePdf } = await import('~/utils/export_pdf')
    await exportZinePdf(blankState, {
      filename: t('templates.printable.pdfFilename'),
    })

    trackZineEvent('zine_pdf_export_succeeded', {
      surface: 'templates_page',
      input_method: 'blank_template',
      duration_ms: Date.now() - startedAt,
    })
  } catch (error) {
    blankDownloadError.value = t('templates.printable.downloadError')
    trackZineEvent('zine_pdf_export_failed', {
      surface: 'templates_page',
      input_method: 'blank_template',
      duration_ms: Date.now() - startedAt,
    })
    trackZineException(error, {
      surface: 'templates_page',
      input_method: 'blank_template',
    })
  } finally {
    isDownloadingBlank.value = false
  }
}
</script>

<template>
  <SeoHead
    path="/templates"
    :title="t('templates.seo.title')"
    :social-title="`${t('templates.seo.title')} | Fanzines`"
    :description="t('templates.seo.description')"
    :social-description="t('templates.seo.socialDescription')"
    :image-alt="t('templates.seo.imageAlt')"
  >
    <link head-key="editor-fonts" rel="stylesheet" :href="EDITOR_FONTS_STYLESHEET_HREF" />
  </SeoHead>

  <div class="templates-page">
    <a class="skip-link" :href="`#${t('templates.anchors.content')}`">{{ t('home.skip') }}</a>

    <header class="site-header band">
      <LocalizedLink to="home" class="brand" :aria-label="t('app.homeLabel')">
        <Icon class="brand-icon" name="i-lucide-scissors" aria-hidden="true" />
        <span>Fanzines</span>
      </LocalizedLink>

      <nav class="site-nav" :aria-label="t('home.nav.label')">
        <a class="nav-link" :href="`#${t('templates.anchors.gallery')}`">
          {{ t('home.nav.templates') }}
        </a>
        <a class="nav-link" :href="`#${t('templates.anchors.printable')}`">
          {{ t('home.nav.print') }}
        </a>
        <LocaleSwitch class="nav-lang" short />
        <LocalizedLink to="editor" class="nav-cta">{{ t('home.nav.editor') }}</LocalizedLink>
      </nav>
    </header>

    <main :id="t('templates.anchors.content')">
      <section class="hero band" aria-labelledby="templates-hero-title">
        <div class="hero-copy">
          <p class="hero-tag">{{ t('templates.hero.tag') }}</p>
          <h1 id="templates-hero-title" class="display hero-title">
            <span v-for="line in toLines(t('templates.hero.title'))" :key="line">{{ line }}</span>
          </h1>
          <p class="hero-lede">{{ t('templates.hero.lede') }}</p>
          <div class="hero-actions">
            <a class="button button-primary" :href="`#${t('templates.anchors.gallery')}`">
              {{ t('templates.hero.primaryCta') }}
              <Icon class="button-icon" name="i-lucide-arrow-down" aria-hidden="true" />
            </a>
            <a class="text-link" :href="`#${t('templates.anchors.printable')}`">
              <Icon class="text-link-icon" name="i-lucide-file-down" aria-hidden="true" />
              {{ t('templates.hero.secondaryCta') }}
            </a>
          </div>
        </div>

        <div class="hero-fan" aria-hidden="true">
          <div
            v-for="(cover, index) in heroCovers"
            :key="cover.id"
            class="hero-cover"
            :class="[`is-slot-${index}`, `is-texture-${cover.texture}`]"
          >
            <LayoutPreview :elements="cover.elements" :background-color="cover.backgroundColor" />
          </div>
        </div>
      </section>

      <section
        :id="t('templates.anchors.gallery')"
        class="gallery band"
        aria-labelledby="gallery-title"
      >
        <div class="section-header">
          <div class="section-heading">
            <p class="eyebrow">{{ t('templates.gallery.eyebrow') }}</p>
            <h2 id="gallery-title" class="display section-title">
              <span v-for="line in toLines(t('templates.gallery.title'))" :key="line">{{
                line
              }}</span>
            </h2>
          </div>
          <p class="section-intro">{{ t('templates.gallery.intro') }}</p>
        </div>

        <div class="templates-grid">
          <article
            v-for="starter in starterCards"
            :key="starter.id"
            class="template-card"
            :data-testid="`template-card-${starter.id}`"
          >
            <div class="card-stage">
              <div class="spread-frame" aria-hidden="true">
                <div class="spread-page" :class="`is-texture-${starter.leftTexture}`">
                  <LayoutPreview
                    :elements="starter.leftElements"
                    :background-color="starter.leftBackgroundColor"
                  />
                  <span class="spread-page-label">{{ starter.leftPageLabel }}</span>
                </div>
                <div class="spread-page" :class="`is-texture-${starter.rightTexture}`">
                  <LayoutPreview
                    :elements="starter.rightElements"
                    :background-color="starter.rightBackgroundColor"
                  />
                  <span class="spread-page-label">{{ starter.rightPageLabel }}</span>
                </div>
              </div>

              <div
                class="spread-tabs"
                role="group"
                :aria-label="t('templates.gallery.previewTabsLabel', { template: starter.name })"
              >
                <button
                  v-for="tab in SPREAD_TABS"
                  :key="tab.id"
                  type="button"
                  class="spread-tab"
                  :class="{ 'is-active': starter.spreadView === tab.id }"
                  :aria-pressed="starter.spreadView === tab.id"
                  @click="setSpreadFor(starter.id, tab.id)"
                >
                  {{ t(tab.labelKey) }}
                </button>
              </div>
            </div>

            <div class="card-body">
              <div class="card-meta">
                <span class="paper-pill">
                  <span
                    class="paper-dot"
                    :style="{ backgroundColor: starter.backgroundColor }"
                    aria-hidden="true"
                  />
                  {{ t('templates.gallery.paperLabel', { paper: starter.paperSummary }) }}
                </span>
                <span class="pages-pill">{{ t('templates.gallery.pagesCount') }}</span>
              </div>

              <div class="card-copy">
                <h3 class="card-title">{{ starter.name }}</h3>
                <p class="card-description">{{ starter.description }}</p>
                <p class="card-best-for">{{ starter.bestFor }}</p>
              </div>

              <div class="card-footer">
                <LocalizedLink
                  to="editor"
                  :qs="{ template: starter.id }"
                  class="button button-primary card-cta"
                  :aria-label="t('templates.gallery.useTemplateAria', { template: starter.name })"
                >
                  {{ t('templates.gallery.useTemplate') }}
                  <Icon class="button-icon" name="i-lucide-arrow-right" aria-hidden="true" />
                </LocalizedLink>
              </div>
            </div>
          </article>
        </div>
      </section>

      <section
        :id="t('templates.anchors.printable')"
        class="printable band"
        aria-labelledby="printable-title"
      >
        <div class="printable-copy">
          <p class="eyebrow is-on-dark">{{ t('templates.printable.eyebrow') }}</p>
          <h2 id="printable-title" class="display section-title">
            <span v-for="line in toLines(t('templates.printable.title'))" :key="line">{{
              line
            }}</span>
          </h2>
          <p class="printable-intro">{{ t('templates.printable.intro') }}</p>
          <p class="printable-note">{{ t('templates.printable.note') }}</p>

          <div class="printable-actions">
            <button
              type="button"
              class="button button-primary"
              :disabled="isDownloadingBlank"
              @click="downloadBlankTemplate"
            >
              <Icon
                class="button-icon"
                :class="{ spinning: isDownloadingBlank }"
                :name="isDownloadingBlank ? 'i-lucide-loader-circle' : 'i-lucide-download'"
                aria-hidden="true"
              />
              {{
                isDownloadingBlank
                  ? t('templates.printable.downloading')
                  : t('templates.printable.downloadCta')
              }}
            </button>

            <LocalizedLink to="editor" class="text-link">
              {{ t('templates.printable.openEditorCta') }}
              <Icon class="text-link-icon" name="i-lucide-arrow-right" aria-hidden="true" />
            </LocalizedLink>
          </div>

          <p v-if="blankDownloadError" class="download-error" role="alert">
            {{ blankDownloadError }}
          </p>

          <ol class="print-steps">
            <li v-for="(step, index) in PRINT_STEPS" :key="step" class="print-step">
              <span class="step-num" aria-hidden="true">{{
                String(index + 1).padStart(2, '0')
              }}</span>
              <div class="step-copy">
                <h3 class="step-title">{{ t(`templates.printable.steps.${step}.title`) }}</h3>
                <p class="step-text">{{ t(`templates.printable.steps.${step}.text`) }}</p>
              </div>
            </li>
          </ol>
        </div>

        <figure class="sheet">
          <figcaption class="sheet-label">{{ t('templates.printable.sheetLabel') }}</figcaption>
          <div class="sheet-grid" role="img" :aria-label="t('templates.printable.sheetAlt')">
            <span
              v-for="panel in sheetPanels"
              :key="panel.label"
              class="sheet-panel"
              :class="{
                'is-flipped': panel.flipped,
                'is-word': panel.word,
                'is-cover': panel.cover,
              }"
            >
              {{ panel.label }}
            </span>
          </div>
          <p class="sheet-note">
            <Icon class="sheet-note-icon" name="i-lucide-scissors" aria-hidden="true" />
            {{ t('templates.printable.sheetNote') }}
          </p>
        </figure>
      </section>

      <section class="final-cta band" aria-labelledby="templates-cta-title">
        <div class="cta-copy">
          <h2 id="templates-cta-title" class="display cta-title">
            <span v-for="line in toLines(t('templates.cta.title'))" :key="line">{{ line }}</span>
          </h2>
          <div class="cta-row">
            <LocalizedLink to="editor" class="button button-dark">
              {{ t('templates.cta.button') }}
              <Icon class="button-icon" name="i-lucide-arrow-right" aria-hidden="true" />
            </LocalizedLink>
            <p class="cta-note">{{ t('templates.cta.note') }}</p>
          </div>
        </div>
      </section>
    </main>

    <footer class="site-footer band">
      <LocalizedLink to="home" class="footer-brand">Fanzines</LocalizedLink>
      <div class="footer-links">
        <span>{{ t('home.footer.by') }}</span>
        <a href="https://krthr.co" target="_blank" rel="author me noopener noreferrer">krthr.co</a>
        <a
          href="https://www.instagram.com/wilson__tovar/"
          target="_blank"
          rel="me noopener noreferrer"
        >
          Instagram
        </a>
        <a
          class="footer-repo"
          href="https://github.com/krthr/fanzines.app"
          target="_blank"
          rel="noopener noreferrer"
        >
          <Icon class="footer-repo-icon" name="i-lucide-github" aria-hidden="true" />
          {{ t('home.footer.repo') }}
        </a>
        <LocalizedLink to="templates">{{ t('home.footer.templates') }}</LocalizedLink>
        <LocalizedLink to="privacy">{{ t('home.footer.privacy') }}</LocalizedLink>
        <LocalizedLink to="terms">{{ t('home.footer.terms') }}</LocalizedLink>
        <LocaleSwitch side="top" />
      </div>
    </footer>
  </div>
</template>

<style scoped>
.templates-page {
  --content: 1200px;
  --gutter: 48px;
  --section-y: 104px;
  display: flex;
  flex-direction: column;
  min-width: 320px;
  min-height: 100dvh;
  overflow-x: clip;
  background: var(--bg);
  color: var(--ink);
  font-family: var(--font-body);
}

.templates-page a:focus-visible,
.templates-page button:focus-visible {
  outline: 3px solid var(--acid);
  outline-offset: 4px;
}

.band {
  padding-inline: max(var(--gutter), calc((100% - var(--content)) / 2));
}

.display {
  margin: 0;
  font-family: var(--font-display);
  font-weight: 400;
  letter-spacing: 0;
  text-transform: uppercase;
}

.display span {
  display: block;
}

.skip-link {
  position: fixed;
  top: 10px;
  left: 10px;
  z-index: 5;
  padding: 10px 14px;
  background: var(--acid);
  color: var(--ink-dark);
  font-weight: 700;
  transform: translateY(-160%);
  transition: transform 180ms ease;
}

.skip-link:focus {
  transform: translateY(0);
}

/* Header */

.site-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 24px;
  padding-block: 28px;
}

.brand {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  font-family: var(--font-display);
  font-size: 22px;
  letter-spacing: 1px;
  line-height: 1.5;
  text-transform: uppercase;
}

.brand-icon {
  width: 20px;
  height: 20px;
  color: var(--orange);
}

.site-nav {
  display: flex;
  align-items: center;
  gap: 32px;
}

.nav-link {
  color: var(--muted);
  font-size: 15px;
  transition: color 180ms ease;
}

.nav-link:hover,
.nav-lang:hover {
  color: var(--ink);
}

.nav-lang {
  color: var(--muted);
  font-size: 15px;
  font-weight: 600;
  transition: color 180ms ease;
}

.nav-cta {
  flex: none;
  padding: 10px 18px;
  background: var(--ink);
  color: var(--ink-dark);
  font-size: 14px;
  font-weight: 600;
  line-height: 18px;
  transition: background 180ms ease;
}

.nav-cta:hover {
  background: var(--acid);
}

/* Buttons */

.button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 10px;
  border: 0;
  font-weight: 700;
  line-height: 1.25;
  cursor: pointer;
  transition:
    transform 180ms ease,
    box-shadow 180ms ease,
    opacity 180ms ease;
}

.button:disabled {
  opacity: 0.65;
  cursor: default;
}

.button-icon {
  flex: none;
  width: 18px;
  height: 18px;
}

.button-primary {
  padding: 16px 24px;
  background: var(--orange);
  box-shadow: 4px 4px 0 var(--orange-deep);
  color: var(--ink-dark);
  font-size: 16px;
}

.button-primary:hover:not(:disabled) {
  transform: translate(-2px, -2px);
  box-shadow: 6px 6px 0 var(--orange-deep);
}

.button-primary:active:not(:disabled) {
  transform: translate(4px, 4px);
  box-shadow: 0 0 0 var(--orange-deep);
}

.button-dark {
  padding: 18px 30px;
  border: 1px solid var(--ink);
  background: var(--ink-dark);
  color: var(--ink);
  font-size: 17px;
}

.button-dark:hover {
  transform: translate(-3px, -3px);
  box-shadow: 4px 4px 0 var(--orange-deep);
}

.text-link {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  font-size: 16px;
  font-weight: 500;
  text-underline-offset: 5px;
}

.text-link:hover {
  text-decoration: underline;
}

.text-link-icon {
  flex: none;
  width: 16px;
  height: 16px;
}

.spinning {
  animation: spin 900ms linear infinite;
}

@keyframes spin {
  to {
    transform: rotate(360deg);
  }
}

/* Hero */

.hero {
  display: grid;
  grid-template-columns: minmax(0, 1.1fr) minmax(0, 0.9fr);
  align-items: center;
  gap: 56px;
  padding-block: 48px 96px;
}

.hero-copy {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 28px;
  min-width: 0;
}

.hero-tag {
  margin: 0;
  padding: 6px 12px;
  background: var(--acid);
  color: var(--ink-dark);
  font-family: var(--font-type);
  font-size: 14px;
  line-height: 1.2;
  transform: rotate(-2deg);
}

.hero-title {
  font-size: clamp(3.6rem, 6.8vw, 5.75rem);
  line-height: 0.95;
}

.hero-lede {
  max-width: 540px;
  margin: 0;
  color: var(--muted);
  font-size: 19px;
  line-height: 1.55;
}

.hero-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 20px;
}

.hero-fan {
  position: relative;
  width: 100%;
  max-width: 480px;
  margin-left: auto;
  aspect-ratio: 480 / 390;
}

.hero-cover {
  position: absolute;
  width: 46%;
  aspect-ratio: 74.25 / 105;
  overflow: hidden;
  border: 6px solid var(--ink);
  box-shadow: 0 20px 40px rgb(0 0 0 / 55%);
}

.hero-cover.is-slot-0 {
  top: 10%;
  left: 2%;
  z-index: 1;
  transform: rotate(-7deg);
}

.hero-cover.is-slot-1 {
  top: 2%;
  left: 27%;
  z-index: 3;
  transform: rotate(1.5deg);
}

.hero-cover.is-slot-2 {
  top: 14%;
  right: 2%;
  z-index: 2;
  transform: rotate(7deg);
}

/* Gallery band (warm cream paper) */

.gallery {
  display: flex;
  flex-direction: column;
  gap: 56px;
  padding-block: var(--section-y);
  background: var(--ink);
  color: var(--ink-dark);
}

.gallery a:focus-visible,
.gallery button:focus-visible {
  outline-color: var(--ink-dark);
  outline-offset: 2px;
}

.section-header {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 32px;
}

.section-heading {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.eyebrow {
  margin: 0;
  color: var(--orange-deep);
  font-family: var(--font-type);
  font-size: 15px;
  line-height: 1.2;
  text-transform: uppercase;
}

.eyebrow.is-on-dark {
  color: var(--acid);
}

.section-title {
  font-size: clamp(2.6rem, 6vw, 4.5rem);
  line-height: 0.95;
}

.section-intro {
  flex: 0 1 430px;
  margin: 0;
  color: var(--text-dark);
  font-size: 18px;
  line-height: 1.55;
}

.templates-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 32px;
}

.template-card {
  display: flex;
  flex-direction: column;
  border: 2px solid var(--ink-dark);
  background: var(--paper);
  box-shadow: 7px 7px 0 var(--ink-dark);
}

.card-stage {
  display: flex;
  flex-direction: column;
  gap: 14px;
  padding: 20px;
  border-bottom: 1.5px solid var(--ed-hairline);
  background: #e4ddd0;
}

.spread-frame {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  border: 1.5px solid var(--ink-dark);
  background: #fff;
  box-shadow: 0 8px 20px rgb(11 10 9 / 14%);
}

.spread-page {
  position: relative;
  aspect-ratio: 74.25 / 105;
  overflow: hidden;
}

.spread-page + .spread-page {
  border-left: 1px solid var(--ed-hairline);
}

.spread-page-label {
  position: absolute;
  right: 6px;
  bottom: 6px;
  padding: 2px 6px;
  background: rgb(11 10 9 / 72%);
  color: var(--ink);
  font-family: var(--font-type);
  font-size: 10px;
  line-height: 1.2;
}

.is-texture-paper-grain::after,
.is-texture-newsprint::after,
.is-texture-kraft::after {
  content: '';
  position: absolute;
  inset: 0;
  pointer-events: none;
}

.is-texture-paper-grain::after {
  background-image: radial-gradient(rgb(78 68 54 / 10%) 1px, transparent 0);
  background-size: 6px 6px;
}

.is-texture-newsprint::after {
  background-image:
    repeating-linear-gradient(0deg, rgb(48 42 34 / 5%) 0 1px, transparent 1px 4px),
    radial-gradient(rgb(40 34 26 / 12%) 1px, transparent 0);
  background-size:
    100% 4px,
    5px 5px;
}

.is-texture-kraft::after {
  background-image:
    repeating-linear-gradient(12deg, rgb(74 48 24 / 8%) 0 1px, transparent 1px 5px),
    radial-gradient(rgb(62 40 20 / 14%) 1px, transparent 0);
  background-size:
    100% 6px,
    5px 5px;
}

.spread-tabs {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.spread-tab {
  padding: 5px 10px;
  border: 1px solid rgb(11 10 9 / 30%);
  background: transparent;
  color: var(--text-dark);
  font-size: 12px;
  font-weight: 600;
  line-height: 1.25;
  cursor: pointer;
  transition:
    background 160ms ease,
    border-color 160ms ease,
    color 160ms ease;
}

.spread-tab:hover {
  border-color: var(--ink-dark);
  color: var(--ink-dark);
}

.spread-tab.is-active {
  border-color: var(--ink-dark);
  background: var(--ink-dark);
  color: var(--ink);
}

.card-body {
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: 16px;
  padding: 22px 24px 24px;
}

.card-meta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px 14px;
  font-size: 13px;
  color: var(--text-dark);
}

.paper-pill {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  font-weight: 600;
}

.paper-dot {
  width: 12px;
  height: 12px;
  border: 1px solid rgb(11 10 9 / 45%);
  flex: none;
}

.pages-pill {
  font-family: var(--font-type);
  font-size: 12px;
  color: var(--orange-deep);
}

.card-copy {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.card-title {
  margin: 0;
  font-size: 24px;
  font-weight: 700;
  line-height: 1.2;
}

.card-description {
  margin: 0;
  color: var(--text-dark);
  font-size: 15px;
  line-height: 1.55;
}

.card-best-for {
  margin: 4px 0 0;
  color: var(--ed-faint);
  font-family: var(--font-type);
  font-size: 13px;
  line-height: 1.4;
}

.card-footer {
  margin-top: auto;
  padding-top: 8px;
}

.card-cta {
  width: 100%;
  padding: 14px 20px;
}

/* Printable blank template band */

.printable {
  display: grid;
  grid-template-columns: minmax(0, 1.05fr) minmax(0, 0.95fr);
  align-items: start;
  gap: 64px;
  padding-block: var(--section-y);
  background: var(--bg);
  color: var(--ink);
}

.printable-copy {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 20px;
}

.printable-intro {
  margin: 0;
  color: var(--ink);
  font-size: 18px;
  line-height: 1.55;
}

.printable-note {
  margin: 0;
  color: var(--muted);
  font-size: 15px;
  line-height: 1.55;
}

.printable-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 18px 24px;
  padding-top: 6px;
}

.download-error {
  margin: 0;
  padding: 10px 14px;
  border: 1px solid var(--orange);
  color: var(--acid);
  font-size: 14px;
  line-height: 1.45;
}

.print-steps {
  display: flex;
  flex-direction: column;
  gap: 20px;
  width: 100%;
  margin-top: 12px;
  padding-top: 24px;
  border-top: 1px solid var(--line);
}

.print-step {
  display: flex;
  align-items: flex-start;
  gap: 16px;
}

.step-num {
  flex: none;
  color: var(--orange);
  font-family: var(--font-type);
  font-size: 18px;
  line-height: 1.3;
}

.step-copy {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.step-title {
  margin: 0;
  font-size: 17px;
  font-weight: 700;
  line-height: 1.3;
}

.step-text {
  margin: 0;
  color: var(--muted);
  font-size: 15px;
  line-height: 1.5;
}

/* A4 sheet diagram */

.sheet {
  display: flex;
  flex-direction: column;
  gap: 14px;
  padding: 24px;
  border: 2px solid var(--ink);
  background: var(--ed-canvas);
  box-shadow: 10px 10px 0 var(--orange);
}

.sheet-label {
  color: var(--acid);
  font-family: var(--font-type);
  font-size: 14px;
  line-height: 1.2;
}

.sheet-grid {
  position: relative;
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  grid-template-rows: repeat(2, minmax(0, 1fr));
  aspect-ratio: 297 / 210;
  border: 2px solid var(--ink-dark);
  background: var(--paper);
  color: var(--ink-dark);
}

.sheet-grid::after {
  content: '';
  position: absolute;
  top: 50%;
  left: 25%;
  width: 50%;
  height: 3px;
  background: var(--orange);
  transform: translateY(-50%);
}

.sheet-panel {
  display: grid;
  place-items: center;
  border-right: 1px dashed rgb(11 10 9 / 35%);
  border-bottom: 1px dashed rgb(11 10 9 / 35%);
  font-family: var(--font-display);
  font-size: clamp(1.3rem, 2.4vw, 2rem);
  color: var(--text-dark);
}

.sheet-panel:nth-child(4n) {
  border-right: 0;
}

.sheet-panel:nth-child(n + 5) {
  border-bottom: 0;
}

.sheet-panel.is-flipped {
  transform: rotate(180deg);
}

.sheet-panel.is-word {
  font-family: var(--font-type);
  font-size: clamp(0.72rem, 1.15vw, 0.92rem);
  font-weight: 700;
  text-transform: uppercase;
}

.sheet-panel.is-cover {
  background: rgb(233 255 92 / 35%);
  color: var(--ink-dark);
}

.sheet-note {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  margin: 0;
  color: var(--muted);
  font-family: var(--font-type);
  font-size: 13px;
  line-height: 1.4;
}

.sheet-note-icon {
  flex: none;
  width: 15px;
  height: 15px;
  color: var(--orange);
}

/* Final CTA */

.final-cta {
  padding-block: 80px;
  background: var(--orange);
  color: var(--ink-dark);
}

.final-cta a:focus-visible {
  outline-color: var(--ink-dark);
}

.cta-copy {
  display: flex;
  flex-direction: column;
  gap: 28px;
}

.cta-title {
  font-size: clamp(2.4rem, 5.5vw, 4.25rem);
  line-height: 0.96;
}

.cta-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 20px 28px;
}

.cta-note {
  margin: 0;
  font-size: 16px;
  font-weight: 500;
}

/* Footer */

.site-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 24px;
  margin-top: auto;
  padding-block: 32px;
}

.footer-brand {
  font-family: var(--font-display);
  font-size: 18px;
  line-height: 1.5;
  text-transform: uppercase;
}

.footer-links {
  display: flex;
  flex-wrap: wrap;
  gap: 8px 28px;
  color: var(--muted);
  font-size: 14px;
  line-height: 1.3;
}

.footer-links a {
  transition: color 180ms ease;
}

.footer-links a:hover {
  color: var(--ink);
}

.footer-repo {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.footer-repo-icon {
  flex: none;
  width: 15px;
  height: 15px;
}

/* Responsive */

@media (max-width: 1040px) {
  .templates-page {
    --gutter: 32px;
    --section-y: 80px;
  }

  .hero {
    grid-template-columns: minmax(0, 1fr);
    gap: 44px;
    padding-block: 36px 72px;
  }

  .hero-fan {
    margin-inline: auto;
  }

  .section-header {
    flex-direction: column;
    align-items: flex-start;
    gap: 18px;
  }

  .section-intro {
    flex: auto;
  }

  .printable {
    grid-template-columns: minmax(0, 1fr);
    gap: 44px;
  }
}

@media (max-width: 860px) {
  .templates-grid {
    grid-template-columns: minmax(0, 1fr);
  }
}

@media (max-width: 760px) {
  .templates-page {
    --gutter: 18px;
    --section-y: 64px;
  }

  .site-header {
    padding-block: 20px;
  }

  .site-nav {
    gap: 18px;
  }

  .nav-link {
    display: none;
  }

  .hero-lede {
    font-size: 17px;
  }

  .card-stage {
    padding: 14px;
  }

  .card-body {
    padding: 18px;
  }

  .sheet {
    padding: 16px;
    box-shadow: 7px 7px 0 var(--orange);
  }

  .site-footer {
    flex-direction: column;
    align-items: flex-start;
    gap: 12px;
  }
}

@media (max-width: 340px) {
  .nav-lang {
    display: none;
  }
}
</style>
