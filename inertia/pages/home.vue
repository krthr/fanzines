<script setup lang="ts">
import { EditorOperation } from '~/utils/editor_operation'
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { usePage } from '@inertiajs/vue3'
import { draftOwner } from '~/utils/draft_session'
import { hasLocalDraft } from '~/utils/local_draft_idb'
import { useI18n } from '~/composables/use_i18n'
import { usePwa } from '~/composables/use_pwa'
import { useZineAnalytics } from '~/composables/use_zine_analytics'
import { useZinePageLabels } from '~/composables/use_zine_page_labels'
import { useZineToast } from '~/composables/use_zine_toast'
import FanzinesLayout from '~/layouts/fanzines.vue'
import SeoHead from '~/components/seo_head.vue'
import SiteHeader from '~/components/site_header.vue'
import SiteFooter from '~/components/site_footer.vue'
import LocalizedLink from '~/components/localized_link.vue'
import HouseZinePage, { type HousePageNumber } from '~/components/house_zine_page.vue'
import LayoutPreview from '~/components/zine/layout_preview.vue'
import ClientOnly from '~/components/ui/client_only.vue'
import Icon from '~/components/ui/icon.vue'
import { getPageLayout, type PageLayoutId } from '~/utils/page_layouts'
import { toLines } from '~/utils/text_lines'
import { HOME_PREVIEW_FONTS_STYLESHEET_HREF, ensureFontStylesheet } from '~/utils/zine_fonts'
import { getTemplatePageStyles, getZineTemplate, type ZineTemplateId } from '~/utils/zine_templates'
import { buildHouseZineCopy, createHouseZineState } from '~/utils/house_zine_pdf'
import {
  HOUSE_ZINE_CLOSING_MARKET,
  HOUSE_ZINE_IMAGES,
  HOUSE_ZINE_SIZES,
} from '~/utils/house_zine_images'

defineOptions({ layout: FanzinesLayout })

type StageId = 'pliego' | 'doblar' | 'cortar' | 'leer'

type ReaderSpread = {
  id: string
  pages: readonly HousePageNumber[]
  labelKey: string
}

const STAGES: readonly { id: StageId; num: string }[] = [
  { id: 'pliego', num: '01' },
  { id: 'doblar', num: '02' },
  { id: 'cortar', num: '03' },
  { id: 'leer', num: '04' },
]

// Mirrors IMPOSITION_SLOTS in utils/zine_layout.ts (1 = front-cover, 2..7 = p1..p6, 8 = back-cover).
const TOP_ROW_PAGES: readonly HousePageNumber[] = [7, 6, 5, 4]
const BOTTOM_ROW_PAGES: readonly HousePageNumber[] = [8, 1, 2, 3]

const READER_SPREADS: readonly ReaderSpread[] = [
  { id: 'cover', pages: [1], labelKey: 'home.stage.reader.cover' },
  { id: '2-3', pages: [2, 3], labelKey: 'home.stage.reader.spread23' },
  { id: '4-5', pages: [4, 5], labelKey: 'home.stage.reader.spread45' },
  { id: '6-7', pages: [6, 7], labelKey: 'home.stage.reader.spread67' },
  { id: 'back', pages: [8], labelKey: 'home.stage.reader.back' },
]

const THUMBNAILS: readonly {
  page: HousePageNumber
  spreadIndex: number
}[] = [
  { page: 1, spreadIndex: 0 },
  { page: 2, spreadIndex: 1 },
  { page: 3, spreadIndex: 1 },
  { page: 4, spreadIndex: 2 },
  { page: 5, spreadIndex: 2 },
  { page: 6, spreadIndex: 3 },
  { page: 7, spreadIndex: 3 },
  { page: 8, spreadIndex: 4 },
]

const SHOWCASE_TEMPLATES: readonly { id: ZineTemplateId; categoryKey: string }[] = [
  { id: 'photo-zine', categoryKey: 'home.templates.categories.photo' },
  { id: 'recipe-zine', categoryKey: 'home.templates.categories.text' },
  { id: 'manifesto', categoryKey: 'home.templates.categories.editorial' },
  { id: 'field-notebook', categoryKey: 'home.templates.categories.collage' },
]

const FAQS = ['need', 'formats', 'account', 'save', 'blackAndWhite', 'fold', 'origin'] as const
const POCKETMOD_TOKEN = '__POCKETMOD__'
const BOOKBINDER_TOKEN = '__BOOKBINDER__'
const PREVIEW_YEAR = new Date().getUTCFullYear()

const { t } = useI18n()
const { canInstall, promptInstall } = usePwa()
const { pageShortLabel } = useZinePageLabels()
const { trackZineEvent, trackEditorFailure } = useZineAnalytics()
const { add: addToast } = useZineToast()

const page = usePage()
const canResume = ref(false)

async function checkDraft() {
  const owner = draftOwner(page.props.user?.id)
  const exists = await hasLocalDraft(owner).catch(() => false)
  if (owner === draftOwner(page.props.user?.id)) canResume.value = exists
}

// Logging out on Home preserves the Inertia page instance.
watch(
  () => page.props.user?.id,
  () => {
    canResume.value = false
    void checkDraft()
  }
)

const activeStage = ref<StageId>('pliego')
// Default to pages 2-3 when entering Leer so the upside-down top row is immediately legible.
const readerSpreadIndex = ref(1)
const isDownloadingHouse = ref(false)
const templatesBandRef = ref<HTMLElement | null>(null)
let templatesObserver: IntersectionObserver | null = null

const currentSpread = computed(() => READER_SPREADS[readerSpreadIndex.value] ?? READER_SPREADS[1])
const canGoPrevSpread = computed(() => readerSpreadIndex.value > 0)
const canGoNextSpread = computed(() => readerSpreadIndex.value < READER_SPREADS.length - 1)

function selectStage(stage: StageId) {
  activeStage.value = stage
}

function openFoldingGuide(event: MouseEvent) {
  event.preventDefault()
  activeStage.value = 'doblar'
  const anchorId = t('home.anchors.how')
  const section = document.getElementById(anchorId)
  section?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  if (window.location.hash !== `#${anchorId}`) {
    window.history.replaceState(null, '', `#${anchorId}`)
  }
}

function syncStageFromHash() {
  const howHash = `#${t('home.anchors.how')}`
  if (window.location.hash === howHash) {
    activeStage.value = 'doblar'
  }
}

function advanceStage() {
  const index = STAGES.findIndex((item) => item.id === activeStage.value)
  if (index === -1 || index >= STAGES.length - 1) return
  activeStage.value = STAGES[index + 1].id
}

function goPrevSpread() {
  if (!canGoPrevSpread.value) return
  readerSpreadIndex.value -= 1
}

function goNextSpread() {
  if (!canGoNextSpread.value) return
  readerSpreadIndex.value += 1
}

function jumpToPage(spreadIndex: number) {
  readerSpreadIndex.value = spreadIndex
}

function isThumbnailActive(pageNum: HousePageNumber) {
  return currentSpread.value.pages.includes(pageNum)
}

function handleKeydown(event: KeyboardEvent) {
  if (activeStage.value !== 'leer') return
  const target = event.target as HTMLElement | null
  if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return

  if (event.key === 'ArrowLeft') {
    event.preventDefault()
    goPrevSpread()
    return
  }

  if (event.key === 'ArrowRight') {
    event.preventDefault()
    goNextSpread()
  }
}

function loadHomePreviewFonts() {
  if (document.head.querySelector('link[data-zine-fonts="editor"]')) {
    return
  }

  ensureFontStylesheet(HOME_PREVIEW_FONTS_STYLESHEET_HREF, 'home-preview')
}

onMounted(() => {
  void checkDraft()
  window.addEventListener('focus', checkDraft)
  syncStageFromHash()
  window.addEventListener('keydown', handleKeydown)
  window.addEventListener('hashchange', syncStageFromHash)

  if (typeof IntersectionObserver === 'undefined' || !templatesBandRef.value) {
    loadHomePreviewFonts()
    return
  }

  templatesObserver = new IntersectionObserver(
    (entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) {
        return
      }

      loadHomePreviewFonts()
      templatesObserver?.disconnect()
      templatesObserver = null
    },
    { rootMargin: '200px 0px' }
  )
  templatesObserver.observe(templatesBandRef.value)
})

onBeforeUnmount(() => {
  window.removeEventListener('focus', checkDraft)
  window.removeEventListener('keydown', handleKeydown)
  window.removeEventListener('hashchange', syncStageFromHash)
  templatesObserver?.disconnect()
  templatesObserver = null
})

function buildPreviewElements(layoutId: PageLayoutId) {
  const layout = getPageLayout(layoutId)
  if (!layout) return []

  return layout.build((key) => t(`editor.layouts.copy.${layoutId}.${key}`, { year: PREVIEW_YEAR }))
}

const templateCards = computed(() =>
  SHOWCASE_TEMPLATES.map(({ id, categoryKey }) => {
    const template = getZineTemplate(id)!
    const coverStyle = getTemplatePageStyles(template)['front-cover']
    return {
      id: template.id,
      name: t(`editor.starters.items.${template.id}.name`),
      category: t(categoryKey),
      backgroundColor: coverStyle.backgroundColor,
      texture: coverStyle.texture,
      elements: buildPreviewElements(template.pages['front-cover']),
    }
  })
)

function faqAnswerParts(faq: (typeof FAQS)[number]) {
  const answer = t(`home.faq.items.${faq}.answer`, {
    pocketmod: POCKETMOD_TOKEN,
    bookbinder: BOOKBINDER_TOKEN,
  })
  return answer.split(new RegExp(`(${POCKETMOD_TOKEN}|${BOOKBINDER_TOKEN})`))
}

async function downloadHouseSheet() {
  if (isDownloadingHouse.value) return

  isDownloadingHouse.value = true
  const startedAt = Date.now()
  trackZineEvent('zine_pdf_export_started', {
    surface: 'home_page',
    input_method: 'house_zine',
    include_guides: true,
    safe_margins: true,
  })

  const operation = new EditorOperation('load_exporter')
  try {
    const state = createHouseZineState(buildHouseZineCopy(t, pageShortLabel))
    const { exportZinePdf } = await import('~/utils/export_pdf')
    operation.step('render')
    await exportZinePdf(state, {
      filename: t('home.houseZine.pdfFilename'),
    })
    trackZineEvent('zine_pdf_export_succeeded', {
      surface: 'home_page',
      input_method: 'house_zine',
      duration_ms: Date.now() - startedAt,
    })
  } catch (error) {
    addToast({
      title: t('home.houseZine.downloadError'),
      color: 'error',
    })
    trackEditorFailure('zine_pdf_export_failed', operation, error, {
      surface: 'home_page',
      input_method: 'house_zine',
      duration_ms: Date.now() - startedAt,
    })
  } finally {
    isDownloadingHouse.value = false
  }
}
</script>

<template>
  <SeoHead
    path="/"
    :title="t('home.seo.title')"
    :social-title="`Fanzines | ${t('home.seo.title')}`"
    :description="t('home.seo.description')"
    :social-description="t('home.seo.socialDescription')"
    :image-alt="t('home.seo.imageAlt')"
  >
    <link
      rel="preload"
      as="image"
      :imagesrcset="HOUSE_ZINE_IMAGES.cover.srcset"
      :imagesizes="HOUSE_ZINE_SIZES.pliego.photo"
      fetchpriority="high"
    />
  </SeoHead>

  <div class="home-page">
    <a class="skip-link" :href="`#${t('home.anchors.content')}`">{{ t('home.skip') }}</a>

    <SiteHeader
      active="home"
      :how-href="`#${t('home.anchors.how')}`"
      @how-click="openFoldingGuide"
    />

    <main :id="t('home.anchors.content')">
      <!-- Act 1: Interactive Cutting Mat -->
      <section :id="t('home.anchors.how')" class="mat-section" aria-labelledby="hero-title">
        <div class="mat-inner">
          <div class="mat-copy">
            <p class="mat-eyebrow">{{ t('home.hero.eyebrow') }}</p>

            <h1 id="hero-title" class="mat-title">
              {{ t(`home.stage.steps.${activeStage}.title`) }}
            </h1>

            <p class="mat-lede">
              {{ t(`home.stage.steps.${activeStage}.body`) }}
            </p>

            <div class="mat-actions">
              <LocalizedLink
                to="editor"
                :qs="canResume ? { draft: 'continue' } : undefined"
                class="btn btn-accent"
              >
                {{ canResume ? t('zines.local.continue') : t('home.hero.cta') }}
              </LocalizedLink>
              <LocalizedLink
                v-if="canResume"
                to="editor"
                :qs="{ draft: 'new' }"
                class="btn btn-on-mat"
              >
                {{ t('zines.actions.newFanzine') }}
              </LocalizedLink>

              <button
                type="button"
                class="btn btn-on-mat"
                :disabled="isDownloadingHouse"
                @click="downloadHouseSheet"
              >
                <Icon
                  v-if="isDownloadingHouse"
                  class="btn-icon spinning"
                  name="i-lucide-loader-circle"
                  aria-hidden="true"
                />
                {{ isDownloadingHouse ? t('home.hero.printingSheet') : t('home.hero.printSheet') }}
              </button>
            </div>

            <ClientOnly>
              <button
                v-if="canInstall"
                type="button"
                class="mat-install-link"
                @click="promptInstall"
              >
                <Icon class="mat-install-icon" name="i-lucide-download" aria-hidden="true" />
                {{ t('app.pwa.install') }}
              </button>
            </ClientOnly>

            <div class="mat-spacer" aria-hidden="true" />

            <nav class="stage-steps" :aria-label="t('home.stage.stepsLabel')">
              <button
                v-for="step in STAGES"
                :key="step.id"
                type="button"
                class="stage-step"
                :class="{ 'is-active': activeStage === step.id }"
                :aria-pressed="activeStage === step.id"
                :data-testid="`stage-step-${step.id}`"
                @click="selectStage(step.id)"
              >
                <span class="stage-step-num">{{ step.num }}</span>
                <span class="stage-step-name">{{ t(`home.stage.steps.${step.id}.label`) }}</span>
              </button>
            </nav>
          </div>

          <div class="mat-stage">
            <div class="stage-viewport" :data-stage="activeStage">
              <!-- Stage 01: Full 4x2 A4 Pliego -->
              <div
                v-if="activeStage === 'pliego'"
                class="pliego-sheet"
                role="region"
                :aria-label="t('home.how.sheetAlt')"
              >
                <div class="pliego-grid">
                  <div v-for="num in TOP_ROW_PAGES" :key="`top-${num}`" class="pliego-cell">
                    <HouseZinePage :page-number="num" flipped />
                  </div>
                  <div v-for="num in BOTTOM_ROW_PAGES" :key="`bot-${num}`" class="pliego-cell">
                    <HouseZinePage :page-number="num" />
                  </div>
                </div>

                <!-- Blue dashed fold lines -->
                <span class="guide-v is-v1" aria-hidden="true" />
                <span class="guide-v is-v2" aria-hidden="true" />
                <span class="guide-v is-v3" aria-hidden="true" />
                <span class="guide-h is-h-left" aria-hidden="true" />
                <span class="guide-h is-h-right" aria-hidden="true" />

                <!-- Orange dashed center cut line + scissors badge -->
                <span class="guide-cut" aria-hidden="true" />
                <span class="cut-badge" aria-hidden="true">
                  <Icon class="cut-badge-icon" name="i-lucide-scissors" />
                </span>
              </div>

              <!-- Stage 02 & 03: Folded Strip / Cutting -->
              <div
                v-else-if="activeStage === 'doblar' || activeStage === 'cortar'"
                class="folded-stage"
              >
                <div class="folded-ghost">
                  <Icon
                    class="folded-ghost-icon"
                    :name="activeStage === 'doblar' ? 'i-lucide-arrow-down' : 'i-lucide-scissors'"
                    aria-hidden="true"
                  />
                  <span>{{ t(`home.stage.steps.${activeStage}.ghostNote`) }}</span>
                </div>

                <div class="folded-strip">
                  <div v-for="num in BOTTOM_ROW_PAGES" :key="`strip-${num}`" class="folded-cell">
                    <HouseZinePage :page-number="num" />
                  </div>

                  <span class="spine-shadow" aria-hidden="true" />
                  <span
                    class="strip-fold is-v1"
                    :class="{ 'is-highlighted': activeStage === 'doblar' }"
                    aria-hidden="true"
                  />
                  <span
                    class="strip-fold is-v2"
                    :class="{ 'is-highlighted': activeStage === 'doblar' }"
                    aria-hidden="true"
                  />
                  <span
                    class="strip-fold is-v3"
                    :class="{ 'is-highlighted': activeStage === 'doblar' }"
                    aria-hidden="true"
                  />

                  <template v-if="activeStage === 'cortar'">
                    <span class="cut-progress" aria-hidden="true" />
                    <span class="cut-pending" aria-hidden="true" />
                    <span class="cut-scissors-active" aria-hidden="true">
                      <Icon class="cut-scissors-icon" name="i-lucide-scissors" />
                    </span>
                  </template>
                </div>
              </div>

              <!-- Stage 04: Interactive Booklet Reader -->
              <div v-else class="reader-stage" data-testid="home-reader-stage">
                <div class="reader-main">
                  <button
                    type="button"
                    class="reader-arrow"
                    :disabled="!canGoPrevSpread"
                    :aria-label="t('home.stage.reader.prev')"
                    @click="goPrevSpread"
                  >
                    <Icon class="reader-arrow-icon" name="i-lucide-arrow-left" aria-hidden="true" />
                  </button>

                  <div class="reader-book-slot">
                    <div
                      class="reader-book"
                      :class="{ 'is-single': currentSpread.pages.length === 1 }"
                    >
                      <div
                        v-for="pageNum in currentSpread.pages"
                        :key="`reader-${pageNum}`"
                        class="reader-page"
                      >
                        <HouseZinePage :page-number="pageNum" size="reader" />
                      </div>
                      <span
                        v-if="currentSpread.pages.length === 2"
                        class="reader-crease"
                        aria-hidden="true"
                      />
                    </div>
                  </div>

                  <button
                    type="button"
                    class="reader-arrow"
                    :disabled="!canGoNextSpread"
                    :aria-label="t('home.stage.reader.next')"
                    @click="goNextSpread"
                  >
                    <Icon
                      class="reader-arrow-icon"
                      name="i-lucide-arrow-right"
                      aria-hidden="true"
                    />
                  </button>
                </div>

                <div class="reader-thumbs" role="group" :aria-label="t('home.stage.reader.pages')">
                  <button
                    v-for="thumb in THUMBNAILS"
                    :key="thumb.page"
                    type="button"
                    class="reader-thumb"
                    :class="{ 'is-active': isThumbnailActive(thumb.page) }"
                    :aria-pressed="isThumbnailActive(thumb.page)"
                    :aria-label="t('home.stage.reader.goToPage', { page: thumb.page })"
                    @click="jumpToPage(thumb.spreadIndex)"
                  >
                    <span class="reader-thumb-sheet" aria-hidden="true">
                      <span class="reader-thumb-render">
                        <HouseZinePage :page-number="thumb.page" size="thumb" />
                      </span>
                    </span>
                    <span class="reader-thumb-num">{{ thumb.page }}</span>
                  </button>
                </div>
              </div>
            </div>

            <div class="stage-footer">
              <span class="stage-caption">
                {{
                  activeStage === 'leer'
                    ? t(currentSpread.labelKey)
                    : t(`home.stage.steps.${activeStage}.caption`)
                }}
              </span>

              <button
                v-if="activeStage !== 'leer'"
                type="button"
                class="stage-cue-btn"
                @click="advanceStage"
              >
                {{ t(`home.stage.steps.${activeStage}.cue`) }}
              </button>
              <span v-else class="stage-cue-text">
                {{ t('home.stage.steps.leer.cue') }}
              </span>
            </div>
          </div>
        </div>
      </section>

      <!-- Act 2: Templates Showcase -->
      <section ref="templatesBandRef" class="templates-band" aria-labelledby="home-templates-title">
        <div class="band-inner">
          <div class="band-head">
            <h2 id="home-templates-title" class="section-title">
              <span v-for="line in toLines(t('home.templates.title'))" :key="line">{{ line }}</span>
            </h2>
            <LocalizedLink to="templates" class="section-link">
              {{ t('home.templates.allLink') }}
              <Icon class="section-link-icon" name="i-lucide-arrow-right" aria-hidden="true" />
            </LocalizedLink>
          </div>

          <div class="templates-row">
            <LocalizedLink
              v-for="card in templateCards"
              :key="card.id"
              to="editor"
              :qs="{ template: card.id }"
              class="tpl-card"
            >
              <div class="tpl-cover">
                <LayoutPreview
                  :elements="card.elements"
                  :background-color="card.backgroundColor"
                  :texture="card.texture"
                  defer-images
                />
              </div>
              <div class="tpl-meta">
                <span class="tpl-name">{{ card.name }}</span>
                <span class="tpl-cat">{{ card.category }}</span>
              </div>
            </LocalizedLink>
          </div>
        </div>
      </section>

      <!-- Act 3: Compact Editorial FAQ (keeps FAQPage JSON-LD aligned with visible copy) -->
      <section :id="t('home.anchors.faq')" class="faq-band" aria-labelledby="faq-title">
        <div class="band-inner faq-grid">
          <div class="faq-head">
            <p class="faq-eyebrow">{{ t('home.faq.sticker') }}</p>
            <h2 id="faq-title" class="section-title">
              <span v-for="line in toLines(t('home.faq.title'))" :key="line">{{ line }}</span>
            </h2>
            <LocalizedLink to="guide" class="faq-guide-link">
              {{ t('home.faq.guideLink') }}
              <Icon class="section-link-icon" name="i-lucide-arrow-right" aria-hidden="true" />
            </LocalizedLink>
          </div>

          <dl class="faq-list">
            <div v-for="(faq, index) in FAQS" :key="faq" class="faq-item">
              <dt class="faq-question">
                <span class="faq-num" aria-hidden="true">{{
                  String(index + 1).padStart(2, '0')
                }}</span>
                <span>{{ t(`home.faq.items.${faq}.question`) }}</span>
              </dt>
              <dd class="faq-answer">
                <template v-for="(part, partIndex) in faqAnswerParts(faq)" :key="partIndex">
                  <a
                    v-if="part === POCKETMOD_TOKEN"
                    href="https://pocketmod.com/"
                    target="_blank"
                    rel="noopener"
                    >PocketMod</a
                  >
                  <a
                    v-else-if="part === BOOKBINDER_TOKEN"
                    href="https://momijizukamori.github.io/bookbinder-js/"
                    target="_blank"
                    rel="noopener"
                    >Bookbinder JS</a
                  >
                  <template v-else>{{ part }}</template>
                </template>
              </dd>
            </div>
          </dl>
        </div>
      </section>

      <!-- Act 4: Closing Band -->
      <section :id="t('home.anchors.print')" class="closing-band" aria-labelledby="cta-title">
        <div class="band-inner closing-grid">
          <figure class="closing-photo">
            <img
              :src="HOUSE_ZINE_CLOSING_MARKET.src"
              :srcset="HOUSE_ZINE_CLOSING_MARKET.srcset"
              :sizes="HOUSE_ZINE_CLOSING_MARKET.sizes"
              :alt="t('home.cta.photoAlt')"
              :width="HOUSE_ZINE_CLOSING_MARKET.width"
              :height="HOUSE_ZINE_CLOSING_MARKET.height"
              loading="lazy"
              decoding="async"
            />
          </figure>

          <div class="closing-copy">
            <h2 id="cta-title" class="section-title">
              {{ t('home.cta.title') }}
            </h2>
            <p class="closing-lede">
              {{ t('home.cta.lede') }}
            </p>
            <div class="closing-actions">
              <LocalizedLink to="editor" class="btn btn-accent btn-lg">
                {{ t('home.cta.button') }}
              </LocalizedLink>
              <button
                type="button"
                class="btn btn-outline-ink btn-lg"
                :disabled="isDownloadingHouse"
                @click="downloadHouseSheet"
              >
                <Icon
                  v-if="isDownloadingHouse"
                  class="btn-icon spinning"
                  name="i-lucide-loader-circle"
                  aria-hidden="true"
                />
                {{ isDownloadingHouse ? t('home.hero.printingSheet') : t('home.cta.printHouse') }}
              </button>
            </div>
          </div>
        </div>
      </section>
    </main>

    <SiteFooter />
  </div>
</template>

<style scoped>
.home-page {
  display: flex;
  min-height: 100dvh;
  flex-direction: column;
  overflow-x: clip;
  background: var(--mc-bg);
  color: var(--mc-ink);
  font-family: var(--mc-font-ui);
}

.home-page a:focus-visible,
.home-page button:focus-visible {
  outline: 2px solid var(--mc-accent);
  outline-offset: 3px;
  border-radius: 2px;
}

.skip-link {
  position: fixed;
  top: 10px;
  left: 10px;
  z-index: 40;
  padding: 10px 14px;
  border-radius: 4px;
  background: var(--mc-accent);
  color: var(--mc-ink);
  font-weight: 600;
  transform: translateY(-160%);
  transition: transform 160ms ease;
}

.skip-link:focus {
  transform: translateY(0);
}

/* Buttons */

.btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  padding: 13px 20px;
  border: 1px solid transparent;
  border-radius: 4px;
  font-family: var(--mc-font-ui);
  font-size: 15px;
  font-weight: 600;
  line-height: 1.2;
  cursor: pointer;
  transition:
    background 160ms ease,
    border-color 160ms ease,
    color 160ms ease,
    opacity 160ms ease;
}

.btn:disabled {
  opacity: 0.65;
  cursor: default;
}

.btn-lg {
  padding: 14px 22px;
  font-size: 16px;
}

.btn-accent {
  background: var(--mc-accent);
  color: var(--mc-ink);
}

.btn-accent:hover:not(:disabled) {
  background: var(--mc-accent-hover);
}

.btn-on-mat {
  border-color: var(--mc-mat-line);
  background: transparent;
  color: var(--mc-mat-text);
}

.btn-on-mat:hover:not(:disabled) {
  border-color: var(--mc-mat-text);
  background: rgb(255 255 255 / 7%);
}

.btn-outline-ink {
  border-color: var(--mc-ink);
  background: transparent;
  color: var(--mc-ink);
}

.btn-outline-ink:hover:not(:disabled) {
  background: var(--mc-ink);
  color: #ffffff;
}

.btn-icon {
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

/* Act 1: Cutting Mat Hero */

.mat-section {
  background-color: var(--mc-mat);
  background-image:
    linear-gradient(to right, rgb(255 255 255 / 4.5%) 1px, transparent 1px),
    linear-gradient(to bottom, rgb(255 255 255 / 4.5%) 1px, transparent 1px);
  background-size: 48px 48px;
  color: var(--mc-mat-text);
}

.mat-inner {
  display: grid;
  grid-template-columns: 344px minmax(0, 1fr);
  align-items: stretch;
  gap: 40px;
  max-width: 1440px;
  margin-inline: auto;
  padding: 44px 48px 52px;
}

.mat-copy {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 20px;
}

.mat-eyebrow {
  margin: 0;
  color: var(--mc-mat-muted);
  font-family: var(--mc-font-mono);
  font-size: 12px;
  letter-spacing: 0.05em;
  text-transform: uppercase;
}

.mat-title {
  margin: 0;
  color: var(--mc-mat-text);
  font-family: var(--mc-font-display);
  font-size: clamp(2.15rem, 3.1vw, 2.85rem);
  font-weight: 700;
  letter-spacing: -0.03em;
  line-height: 1.04;
  text-wrap: balance;
}

.mat-lede {
  margin: 0;
  color: var(--mc-mat-text);
  font-size: 17px;
  line-height: 1.5;
  opacity: 0.92;
}

.mat-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  padding-top: 8px;
}

.mat-install-link {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--mc-mat-muted);
  font-size: 14px;
  font-weight: 500;
  cursor: pointer;
}

.mat-install-link:hover {
  color: var(--mc-mat-text);
}

.mat-install-icon {
  width: 15px;
  height: 15px;
}

.mat-spacer {
  flex: 1;
  min-height: 20px;
}

.stage-steps {
  display: flex;
  width: 100%;
  flex-direction: column;
}

.stage-step {
  display: flex;
  width: 100%;
  align-items: center;
  gap: 12px;
  padding: 10px 0;
  border: 0;
  border-top: 1px solid var(--mc-mat-line);
  background: transparent;
  color: var(--mc-mat-muted);
  font-size: 15px;
  font-weight: 400;
  text-align: left;
  cursor: pointer;
  transition:
    border-color 160ms ease,
    color 160ms ease;
}

.stage-step:hover {
  color: var(--mc-mat-text);
}

.stage-step.is-active {
  border-top-color: var(--mc-accent-on-mat);
  color: var(--mc-mat-text);
  font-weight: 600;
}

.stage-step-num {
  font-family: var(--mc-font-mono);
  font-size: 12px;
  color: var(--mc-mat-muted);
}

.stage-step.is-active .stage-step-num {
  color: var(--mc-accent-on-mat);
}

/* Stage Viewport */

.mat-stage {
  display: flex;
  min-width: 0;
  flex-direction: column;
  justify-content: flex-start;
  gap: 14px;
}

.stage-viewport {
  position: relative;
  width: 100%;
  aspect-ratio: 297 / 210;
}

/* Stage 01: Full Pliego */

.pliego-sheet {
  position: absolute;
  inset: 0;
  overflow: hidden;
  background: #ffffff;
  box-shadow: 0 24px 56px rgb(8 20 16 / 42%);
}

.pliego-grid {
  display: grid;
  width: 100%;
  height: 100%;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  grid-template-rows: repeat(2, minmax(0, 1fr));
}

.pliego-cell {
  min-width: 0;
  min-height: 0;
  overflow: hidden;
}

.guide-v {
  position: absolute;
  top: 0;
  bottom: 0;
  width: 0;
  border-left: 1.5px dashed var(--mc-guide);
  pointer-events: none;
  opacity: 0.85;
}

.guide-v.is-v1 {
  left: 25%;
}

.guide-v.is-v2 {
  left: 50%;
}

.guide-v.is-v3 {
  left: 75%;
}

.guide-h {
  position: absolute;
  top: 50%;
  height: 0;
  border-top: 1.5px dashed var(--mc-guide);
  pointer-events: none;
  opacity: 0.85;
}

.guide-h.is-h-left {
  left: 0;
  width: 25%;
}

.guide-h.is-h-right {
  right: 0;
  width: 25%;
}

.guide-cut {
  position: absolute;
  top: 50%;
  left: 25%;
  width: 50%;
  height: 0;
  border-top: 2px dashed var(--mc-accent);
  pointer-events: none;
}

.cut-badge {
  position: absolute;
  top: 50%;
  left: 25%;
  display: grid;
  width: 26px;
  height: 26px;
  place-items: center;
  border-radius: 50%;
  background: #ffffff;
  box-shadow: 0 2px 8px rgb(21 23 22 / 28%);
  color: var(--mc-accent);
  transform: translate(-50%, -50%);
  pointer-events: none;
}

.cut-badge-icon {
  width: 14px;
  height: 14px;
}

/* Stage 02 & 03: Folded Strip */

.folded-stage {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
}

.folded-ghost {
  display: flex;
  flex: 1;
  align-items: center;
  justify-content: center;
  gap: 8px;
  border: 1.5px dashed var(--mc-mat-line);
  border-bottom: 0;
  color: var(--mc-mat-muted);
  font-family: var(--mc-font-mono);
  font-size: 12px;
}

.folded-ghost-icon {
  width: 16px;
  height: 16px;
}

.folded-strip {
  position: relative;
  display: grid;
  flex: 1;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  background: #ffffff;
  box-shadow: 0 24px 56px rgb(8 20 16 / 45%);
}

.folded-cell {
  min-width: 0;
  min-height: 0;
  overflow: hidden;
}

.spine-shadow {
  position: absolute;
  top: 0;
  right: 0;
  left: 0;
  height: 16px;
  background: linear-gradient(to bottom, rgb(21 23 22 / 22%), transparent);
  pointer-events: none;
}

.strip-fold {
  position: absolute;
  top: 0;
  bottom: 0;
  width: 0;
  border-left: 1.5px dashed var(--mc-guide);
  opacity: 0.7;
  pointer-events: none;
}

.strip-fold.is-highlighted {
  border-left-width: 2px;
  opacity: 1;
}

.strip-fold.is-v1 {
  left: 25%;
}

.strip-fold.is-v2 {
  left: 50%;
}

.strip-fold.is-v3 {
  left: 75%;
}

.cut-progress {
  position: absolute;
  top: -2px;
  left: 25%;
  width: 31%;
  height: 4px;
  background: var(--mc-accent);
  pointer-events: none;
}

.cut-pending {
  position: absolute;
  top: 0;
  left: 56%;
  width: 19%;
  height: 0;
  border-top: 2px dashed var(--mc-accent);
  pointer-events: none;
}

.cut-scissors-active {
  position: absolute;
  top: 0;
  left: 56%;
  display: grid;
  width: 32px;
  height: 32px;
  place-items: center;
  border-radius: 50%;
  background: var(--mc-accent);
  box-shadow: 0 6px 16px rgb(21 23 22 / 35%);
  color: var(--mc-ink);
  transform: translate(-50%, -50%);
  pointer-events: none;
}

.cut-scissors-icon {
  width: 16px;
  height: 16px;
}

/* Stage 04: Interactive Reader */

.reader-stage {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 20px;
}

.reader-main {
  display: flex;
  width: 100%;
  flex: 1 1 0;
  min-height: 0;
  align-items: center;
  justify-content: center;
  gap: 20px;
}

.reader-arrow {
  display: grid;
  flex: none;
  width: 48px;
  height: 48px;
  place-items: center;
  border: 1px solid var(--mc-mat-line);
  border-radius: 50%;
  background: transparent;
  color: var(--mc-mat-text);
  cursor: pointer;
  transition:
    background 160ms ease,
    border-color 160ms ease,
    opacity 160ms ease;
}

.reader-arrow:hover:not(:disabled) {
  border-color: var(--mc-mat-text);
  background: rgb(255 255 255 / 8%);
}

.reader-arrow:disabled {
  opacity: 0.35;
  cursor: default;
}

.reader-arrow-icon {
  width: 20px;
  height: 20px;
}

.reader-book-slot {
  container-type: size;
  display: grid;
  flex: 1 1 0;
  height: 100%;
  min-width: 0;
  min-height: 0;
  place-items: center;
}

.reader-book {
  position: relative;
  display: grid;
  width: min(100cqi, calc(100cqb * 148.5 / 105), 720px);
  aspect-ratio: 148.5 / 105;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  overflow: hidden;
  background: #ffffff;
  box-shadow: 0 28px 64px rgb(8 20 16 / 48%);
}

.reader-book.is-single {
  width: min(100cqi, calc(100cqb * 74.25 / 105), 360px);
  aspect-ratio: 74.25 / 105;
  grid-template-columns: minmax(0, 1fr);
  box-shadow:
    0 28px 64px rgb(8 20 16 / 52%),
    0 0 0 1px rgb(255 255 255 / 12%);
}

.reader-page {
  position: relative;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
}

.reader-crease {
  position: absolute;
  top: 0;
  bottom: 0;
  left: 50%;
  width: 36px;
  background: linear-gradient(
    to right,
    transparent,
    rgb(21 23 22 / 14%) 46%,
    rgb(21 23 22 / 22%) 50%,
    rgb(21 23 22 / 10%) 56%,
    transparent
  );
  transform: translateX(-50%);
  pointer-events: none;
}

.reader-thumbs {
  display: flex;
  flex: none;
  flex-wrap: wrap;
  justify-content: center;
  gap: 8px;
}

.reader-thumb {
  --thumb-w: 42px;
  --thumb-h: 59.4px;
  --thumb-scale: 0.21;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--mc-mat-muted);
  cursor: pointer;
}

.reader-thumb-sheet {
  position: relative;
  display: block;
  width: var(--thumb-w);
  height: var(--thumb-h);
  overflow: hidden;
  border: 1.5px solid rgb(255 255 255 / 18%);
  border-radius: 2px;
  background: #ffffff;
  transition:
    border-color 150ms ease,
    transform 150ms ease;
}

.reader-thumb-render {
  position: absolute;
  top: 0;
  left: 0;
  width: 200px;
  height: 282.84px;
  transform: scale(var(--thumb-scale));
  transform-origin: top left;
  pointer-events: none;
}

.reader-thumb:hover .reader-thumb-sheet {
  transform: translateY(-2px);
}

.reader-thumb.is-active .reader-thumb-sheet {
  border-color: var(--mc-accent-on-mat);
  box-shadow: 0 0 0 1px var(--mc-accent-on-mat);
}

.reader-thumb-num {
  font-family: var(--mc-font-mono);
  font-size: 11px;
}

.reader-thumb.is-active .reader-thumb-num {
  color: var(--mc-mat-text);
  font-weight: 500;
}

/* Stage Footer */

.stage-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  font-family: var(--mc-font-mono);
  font-size: 12px;
}

.stage-caption {
  color: var(--mc-mat-muted);
}

.stage-cue-btn {
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--mc-mat-text);
  font-family: var(--mc-font-mono);
  font-size: 12px;
  cursor: pointer;
}

.stage-cue-btn:hover {
  color: var(--mc-accent-on-mat);
}

.stage-cue-text {
  color: var(--mc-mat-text);
}

/* Shared Below-the-Fold Bands */

.band-inner {
  max-width: 1440px;
  margin-inline: auto;
  padding-inline: 48px;
}

.section-title {
  margin: 0;
  color: var(--mc-ink);
  font-family: var(--mc-font-display);
  font-size: clamp(2.1rem, 3.35vw, 3rem);
  font-weight: 700;
  letter-spacing: -0.025em;
  line-height: 1.05;
}

.section-title span {
  display: block;
}

/* Act 2: Templates Showcase */

.templates-band {
  padding-block: 96px;
  background: var(--mc-bg);
}

.band-head {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 24px;
  margin-bottom: 48px;
}

.section-link {
  display: inline-flex;
  flex: none;
  min-height: 44px;
  align-items: center;
  gap: 6px;
  color: var(--mc-ink);
  font-size: 16px;
  font-weight: 600;
  transition: color 160ms ease;
}

.section-link:hover {
  color: var(--mc-accent);
}

.section-link-icon {
  width: 17px;
  height: 17px;
}

.templates-row {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 32px;
}

.tpl-card {
  display: flex;
  flex-direction: column;
  gap: 12px;
  color: var(--mc-ink);
}

.tpl-cover {
  position: relative;
  aspect-ratio: 74.25 / 105;
  overflow: hidden;
  border: 1px solid rgb(21 23 22 / 8%);
  background: #ffffff;
  box-shadow: 0 12px 28px rgb(21 23 22 / 8%);
  transition:
    transform 180ms ease,
    box-shadow 180ms ease;
}

.tpl-card:hover .tpl-cover {
  transform: translateY(-4px);
  box-shadow: 0 18px 36px rgb(21 23 22 / 14%);
}

.tpl-meta {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 12px;
}

.tpl-name {
  font-size: 16px;
  font-weight: 600;
  line-height: 1.3;
}

.tpl-cat {
  color: var(--mc-muted);
  font-family: var(--mc-font-mono);
  font-size: 12px;
}

/* Act 3: Editorial FAQ */

.faq-band {
  padding-block: 88px;
  border-top: 1px solid var(--mc-line);
  background: var(--mc-bg);
}

.faq-grid {
  display: grid;
  grid-template-columns: 344px minmax(0, 1fr);
  gap: 48px;
  align-items: start;
}

.faq-head {
  position: sticky;
  top: 32px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.faq-eyebrow {
  margin: 0;
  color: var(--mc-muted);
  font-family: var(--mc-font-mono);
  font-size: 12px;
  letter-spacing: 0.04em;
  text-transform: uppercase;
}

.faq-guide-link {
  display: inline-flex;
  min-height: 44px;
  align-items: center;
  gap: 6px;
  margin-top: 8px;
  color: var(--mc-ink);
  font-size: 15px;
  font-weight: 600;
  transition: color 160ms ease;
}

.faq-guide-link:hover {
  color: var(--mc-accent);
}

.faq-list {
  display: flex;
  flex-direction: column;
}

.faq-item {
  display: grid;
  grid-template-columns: minmax(0, 0.95fr) minmax(0, 1.25fr);
  gap: 12px 32px;
  padding-block: 24px;
  border-top: 1px solid var(--mc-line);
}

.faq-item:last-child {
  border-bottom: 1px solid var(--mc-line);
}

.faq-question {
  display: flex;
  align-items: baseline;
  gap: 12px;
  color: var(--mc-ink);
  font-size: 16px;
  font-weight: 600;
  line-height: 1.4;
}

.faq-num {
  flex: none;
  color: var(--mc-accent);
  font-family: var(--mc-font-mono);
  font-size: 12px;
}

.faq-answer {
  margin: 0;
  color: var(--mc-muted);
  font-size: 15px;
  line-height: 1.6;
}

.faq-answer a {
  color: var(--mc-ink);
  font-weight: 500;
  text-decoration: underline;
  text-underline-offset: 3px;
}

.faq-answer a:hover {
  color: var(--mc-accent);
}

/* Act 4: Closing Band */

.closing-band {
  padding-block: 88px;
  background: var(--mc-surface);
}

.closing-grid {
  display: grid;
  grid-template-columns: minmax(0, 520px) minmax(0, 1fr);
  align-items: center;
  gap: 64px;
}

.closing-photo {
  overflow: hidden;
  aspect-ratio: 520 / 360;
  background: var(--mc-line);
}

.closing-photo img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.closing-copy {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 20px;
}

.closing-lede {
  max-width: 520px;
  margin: 0;
  color: var(--mc-ink);
  font-size: 18px;
  line-height: 1.5;
}

.closing-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  padding-top: 8px;
}

/* Responsive */

@media (max-width: 1120px) {
  .mat-inner {
    grid-template-columns: minmax(0, 1fr);
    min-height: auto;
    gap: 32px;
    padding: 36px 28px 44px;
  }

  .mat-copy {
    padding-top: 0;
  }

  .mat-spacer {
    display: none;
  }

  .stage-steps {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 12px;
  }

  .band-inner {
    padding-inline: 28px;
  }

  .templates-row {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 24px;
  }

  .faq-grid {
    grid-template-columns: minmax(0, 1fr);
    gap: 32px;
  }

  .faq-head {
    position: static;
  }

  .closing-grid {
    grid-template-columns: minmax(0, 1fr);
    gap: 36px;
  }
}

@media (max-width: 760px) {
  .mat-inner {
    padding: 28px 18px 36px;
  }

  .mat-lede {
    font-size: 16px;
  }

  .stage-steps {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 4px 14px;
  }

  .stage-viewport {
    aspect-ratio: auto;
  }

  .pliego-sheet {
    position: relative;
    aspect-ratio: 297 / 210;
  }

  .folded-stage {
    position: relative;
    aspect-ratio: 297 / 210;
  }

  .reader-stage {
    position: relative;
    padding-block: 12px;
  }

  .reader-main {
    flex: none;
    gap: 10px;
  }

  .reader-arrow {
    width: 38px;
    height: 38px;
  }

  .reader-book-slot {
    container-type: normal;
    height: auto;
  }

  .reader-book {
    width: 100%;
  }

  .reader-book.is-single {
    width: 50%;
  }

  .reader-thumb {
    --thumb-w: 32px;
    --thumb-h: 45.25px;
    --thumb-scale: 0.16;
  }

  .stage-footer {
    flex-direction: column;
    align-items: flex-start;
    gap: 6px;
  }

  .band-inner {
    padding-inline: 18px;
  }

  .templates-band {
    padding-block: 64px;
  }

  .band-head {
    flex-direction: column;
    align-items: flex-start;
    margin-bottom: 32px;
  }

  .templates-row {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 18px;
  }

  .faq-band {
    padding-block: 64px;
  }

  .faq-item {
    grid-template-columns: minmax(0, 1fr);
    gap: 8px;
  }

  .closing-band {
    padding-block: 64px;
  }

  .closing-lede {
    font-size: 16px;
  }
}

@media (max-width: 480px) {
  .reader-thumbs {
    width: min(100%, 312px);
    justify-content: space-between;
    column-gap: 0;
  }

  .templates-row {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>
