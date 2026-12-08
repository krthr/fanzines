<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from '~/composables/use_i18n'
import SeoHead from '~/components/seo_head.vue'
import LocalizedLink from '~/components/localized_link.vue'
import LocaleSwitch from '~/components/locale_switch.vue'
import Icon from '~/components/ui/icon.vue'
import { toLines } from '~/utils/text_lines'

type LegalDoc = 'privacy' | 'terms'

type SectionSpec = {
  key: string
  hasP1?: boolean
  items?: readonly string[]
  hasP2?: boolean
}

const props = defineProps<{
  doc: LegalDoc
}>()

const { t } = useI18n()

const EMAIL_TOKEN = '__EMAIL__'
const AUTHOR_TOKEN = '__AUTHOR__'
const REPO_TOKEN = '__REPO__'
const PRIVACY_TOKEN = '__PRIVACY__'
const TERMS_TOKEN = '__TERMS__'

const TOKEN_PATTERN = new RegExp(
  `(${EMAIL_TOKEN}|${AUTHOR_TOKEN}|${REPO_TOKEN}|${PRIVACY_TOKEN}|${TERMS_TOKEN})`
)

const SUMMARY_KEYS: Record<LegalDoc, readonly string[]> = {
  privacy: ['local', 'account', 'noSelling'],
  terms: ['yours', 'free', 'open'],
}

const SECTION_SPECS: Record<LegalDoc, readonly SectionSpec[]> = {
  privacy: [
    { key: 'controller', hasP1: true, hasP2: true },
    { key: 'editor', hasP1: true, hasP2: true },
    { key: 'account', hasP1: true, items: ['identity', 'noPassword', 'scopes'] },
    { key: 'cookies', hasP1: true, items: ['session', 'lastLogin'] },
    { key: 'services', hasP1: true, items: ['posthog', 'google', 'fonts'], hasP2: true },
    { key: 'retention', hasP1: true, hasP2: true },
    { key: 'rights', hasP1: true, items: ['access', 'deletion', 'revoke'], hasP2: true },
    { key: 'children', hasP1: true },
    { key: 'changes', hasP1: true, hasP2: true },
  ],
  terms: [
    { key: 'about', hasP1: true, hasP2: true },
    { key: 'service', hasP1: true, hasP2: true },
    { key: 'content', hasP1: true, items: ['ownership', 'local', 'responsibility'] },
    { key: 'conduct', hasP1: true, items: ['lawful', 'security', 'enforcement'] },
    { key: 'ip', hasP1: true, hasP2: true },
    { key: 'availability', hasP1: true, hasP2: true },
    { key: 'liability', hasP1: true },
    { key: 'changes', hasP1: true, hasP2: true },
    { key: 'law', hasP1: true, hasP2: true },
  ],
}

const seoPath = computed<'/privacy' | '/terms'>(() =>
  props.doc === 'privacy' ? '/privacy' : '/terms'
)
const summaryKeys = computed(() => SUMMARY_KEYS[props.doc])
const sections = computed(() => SECTION_SPECS[props.doc])

function richParts(key: string): string[] {
  const message = t(key, {
    email: EMAIL_TOKEN,
    author: AUTHOR_TOKEN,
    repo: REPO_TOKEN,
    privacy: PRIVACY_TOKEN,
    terms: TERMS_TOKEN,
  })
  return message.split(TOKEN_PATTERN)
}
</script>

<template>
  <SeoHead
    :path="seoPath"
    :title="t(`legal.${doc}.seo.title`)"
    :social-title="`${t(`legal.${doc}.seo.title`)} | Fanzines`"
    :description="t(`legal.${doc}.seo.description`)"
    :image-alt="t(`legal.${doc}.seo.imageAlt`)"
  />

  <div class="legal-page">
    <a class="skip-link" href="#legal-content">{{ t('home.skip') }}</a>

    <header class="site-header band">
      <LocalizedLink to="home" class="brand" :aria-label="t('app.homeLabel')">
        <Icon class="brand-icon" name="i-lucide-scissors" aria-hidden="true" />
        <span>Fanzines</span>
      </LocalizedLink>

      <nav class="site-nav" :aria-label="t('legal.nav.label')">
        <LocalizedLink
          to="privacy"
          class="nav-link"
          :class="{ 'is-active': doc === 'privacy' }"
          :aria-current="doc === 'privacy' ? 'page' : undefined"
        >
          {{ t('legal.nav.privacy') }}
        </LocalizedLink>
        <LocalizedLink
          to="terms"
          class="nav-link"
          :class="{ 'is-active': doc === 'terms' }"
          :aria-current="doc === 'terms' ? 'page' : undefined"
        >
          {{ t('legal.nav.terms') }}
        </LocalizedLink>
        <LocaleSwitch class="nav-lang" short />
        <LocalizedLink to="editor" class="nav-cta">{{ t('home.nav.editor') }}</LocalizedLink>
      </nav>
    </header>

    <main id="legal-content">
      <section class="legal-hero band" aria-labelledby="legal-title">
        <div class="legal-hero-copy">
          <p class="legal-tag">{{ t(`legal.${doc}.tag`) }}</p>
          <h1 id="legal-title" class="display legal-title">
            <span v-for="line in toLines(t(`legal.${doc}.title`))" :key="line">{{ line }}</span>
          </h1>
          <p class="legal-lede">{{ t(`legal.${doc}.lede`) }}</p>

          <nav class="legal-tabs" :aria-label="t('legal.nav.label')">
            <LocalizedLink
              to="privacy"
              class="legal-tab"
              :class="{ 'is-active': doc === 'privacy' }"
              :aria-current="doc === 'privacy' ? 'page' : undefined"
            >
              {{ t('legal.privacy.seo.title') }}
            </LocalizedLink>
            <LocalizedLink
              to="terms"
              class="legal-tab"
              :class="{ 'is-active': doc === 'terms' }"
              :aria-current="doc === 'terms' ? 'page' : undefined"
            >
              {{ t('legal.terms.seo.title') }}
            </LocalizedLink>
          </nav>
        </div>

        <aside class="summary-card" :aria-label="t(`legal.${doc}.summaryTitle`)">
          <p class="summary-eyebrow">{{ t(`legal.${doc}.summaryTitle`) }}</p>
          <ul class="summary-list">
            <li v-for="(itemKey, index) in summaryKeys" :key="itemKey" class="summary-item">
              <span class="summary-num" aria-hidden="true">{{
                String(index + 1).padStart(2, '0')
              }}</span>
              <span>{{ t(`legal.${doc}.summary.${itemKey}`) }}</span>
            </li>
          </ul>
        </aside>
      </section>

      <section class="legal-body band">
        <aside class="legal-aside">
          <nav class="toc" :aria-label="t('legal.toc.title')">
            <p class="toc-title">{{ t('legal.toc.title') }}</p>
            <ol class="toc-list">
              <li v-for="(section, index) in sections" :key="section.key">
                <a class="toc-link" :href="`#section-${section.key}`">
                  <span class="toc-num" aria-hidden="true">{{
                    String(index + 1).padStart(2, '0')
                  }}</span>
                  <span>{{ t(`legal.${doc}.sections.${section.key}.title`) }}</span>
                </a>
              </li>
            </ol>
          </nav>

          <div class="contact-card">
            <p class="contact-title">{{ t('legal.contact.title') }}</p>
            <p class="contact-body">
              <template v-for="(part, index) in richParts('legal.contact.body')" :key="index">
                <a v-if="part === EMAIL_TOKEN" href="mailto:info@fanzines.app">info@fanzines.app</a>
                <a
                  v-else-if="part === AUTHOR_TOKEN"
                  href="https://krthr.co"
                  target="_blank"
                  rel="author me noopener noreferrer"
                >
                  Wilson Tovar
                </a>
                <template v-else>{{ part }}</template>
              </template>
            </p>
          </div>
        </aside>

        <article class="legal-article">
          <section
            v-for="(section, index) in sections"
            :id="`section-${section.key}`"
            :key="section.key"
            class="legal-section"
          >
            <div class="section-head">
              <span class="section-num" aria-hidden="true">{{
                String(index + 1).padStart(2, '0')
              }}</span>
              <h2 class="section-title">{{ t(`legal.${doc}.sections.${section.key}.title`) }}</h2>
            </div>

            <div class="section-content">
              <p v-if="section.hasP1" class="section-text">
                <template
                  v-for="(part, partIndex) in richParts(`legal.${doc}.sections.${section.key}.p1`)"
                  :key="partIndex"
                >
                  <a v-if="part === EMAIL_TOKEN" href="mailto:info@fanzines.app">
                    info@fanzines.app
                  </a>
                  <a
                    v-else-if="part === AUTHOR_TOKEN"
                    href="https://krthr.co"
                    target="_blank"
                    rel="author me noopener noreferrer"
                  >
                    Wilson Tovar
                  </a>
                  <a
                    v-else-if="part === REPO_TOKEN"
                    href="https://github.com/krthr/fanzines.app"
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    GitHub
                  </a>
                  <LocalizedLink v-else-if="part === PRIVACY_TOKEN" to="privacy">
                    {{ t('legal.privacy.seo.title') }}
                  </LocalizedLink>
                  <LocalizedLink v-else-if="part === TERMS_TOKEN" to="terms">
                    {{ t('legal.terms.seo.title') }}
                  </LocalizedLink>
                  <template v-else>{{ part }}</template>
                </template>
              </p>

              <ul v-if="section.items?.length" class="section-list">
                <li v-for="itemKey in section.items" :key="itemKey" class="section-list-item">
                  <template
                    v-for="(part, partIndex) in richParts(
                      `legal.${doc}.sections.${section.key}.items.${itemKey}`
                    )"
                    :key="partIndex"
                  >
                    <a v-if="part === EMAIL_TOKEN" href="mailto:info@fanzines.app">
                      info@fanzines.app
                    </a>
                    <a
                      v-else-if="part === AUTHOR_TOKEN"
                      href="https://krthr.co"
                      target="_blank"
                      rel="author me noopener noreferrer"
                    >
                      Wilson Tovar
                    </a>
                    <a
                      v-else-if="part === REPO_TOKEN"
                      href="https://github.com/krthr/fanzines.app"
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      GitHub
                    </a>
                    <LocalizedLink v-else-if="part === PRIVACY_TOKEN" to="privacy">
                      {{ t('legal.privacy.seo.title') }}
                    </LocalizedLink>
                    <LocalizedLink v-else-if="part === TERMS_TOKEN" to="terms">
                      {{ t('legal.terms.seo.title') }}
                    </LocalizedLink>
                    <template v-else>{{ part }}</template>
                  </template>
                </li>
              </ul>

              <p v-if="section.hasP2" class="section-text">
                <template
                  v-for="(part, partIndex) in richParts(`legal.${doc}.sections.${section.key}.p2`)"
                  :key="partIndex"
                >
                  <a v-if="part === EMAIL_TOKEN" href="mailto:info@fanzines.app">
                    info@fanzines.app
                  </a>
                  <a
                    v-else-if="part === AUTHOR_TOKEN"
                    href="https://krthr.co"
                    target="_blank"
                    rel="author me noopener noreferrer"
                  >
                    Wilson Tovar
                  </a>
                  <a
                    v-else-if="part === REPO_TOKEN"
                    href="https://github.com/krthr/fanzines.app"
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    GitHub
                  </a>
                  <LocalizedLink v-else-if="part === PRIVACY_TOKEN" to="privacy">
                    {{ t('legal.privacy.seo.title') }}
                  </LocalizedLink>
                  <LocalizedLink v-else-if="part === TERMS_TOKEN" to="terms">
                    {{ t('legal.terms.seo.title') }}
                  </LocalizedLink>
                  <template v-else>{{ part }}</template>
                </template>
              </p>
            </div>
          </section>
        </article>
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
        <LocalizedLink to="privacy">{{ t('home.footer.privacy') }}</LocalizedLink>
        <LocalizedLink to="terms">{{ t('home.footer.terms') }}</LocalizedLink>
        <LocaleSwitch side="top" />
      </div>
    </footer>
  </div>
</template>

<style scoped>
.legal-page {
  --content: 1200px;
  --gutter: 48px;
  display: flex;
  flex-direction: column;
  min-width: 320px;
  min-height: 100dvh;
  overflow-x: clip;
  background: var(--bg);
  color: var(--ink);
  font-family: var(--font-body);
}

.legal-page a:focus-visible {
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
.nav-link.is-active,
.nav-lang:hover {
  color: var(--ink);
}

.nav-link.is-active {
  font-weight: 600;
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

/* Hero */

.legal-hero {
  display: grid;
  grid-template-columns: minmax(0, 1.15fr) minmax(0, 0.85fr);
  align-items: end;
  gap: 56px;
  padding-block: 48px 80px;
}

.legal-hero-copy {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 24px;
  min-width: 0;
}

.legal-tag {
  margin: 0;
  padding: 6px 12px;
  background: var(--acid);
  color: var(--ink-dark);
  font-family: var(--font-type);
  font-size: 14px;
  line-height: 1.2;
  transform: rotate(-2deg);
}

.legal-title {
  font-size: clamp(3.25rem, 6.4vw, 5.25rem);
  line-height: 0.95;
}

.legal-lede {
  max-width: 580px;
  margin: 0;
  color: var(--muted);
  font-size: 19px;
  line-height: 1.55;
}

.legal-tabs {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  padding-top: 8px;
}

.legal-tab {
  padding: 9px 16px;
  border: 1.5px solid var(--line);
  color: var(--muted);
  font-size: 14px;
  font-weight: 600;
  line-height: 1.2;
  transition:
    border-color 180ms ease,
    background 180ms ease,
    color 180ms ease;
}

.legal-tab:hover {
  border-color: var(--ink);
  color: var(--ink);
}

.legal-tab.is-active {
  border-color: var(--orange);
  background: var(--orange);
  color: var(--ink-dark);
}

.summary-card {
  display: flex;
  flex-direction: column;
  gap: 20px;
  padding: 28px;
  border: 2px solid var(--ink);
  background: var(--ed-canvas);
  box-shadow: 10px 10px 0 var(--orange);
}

.summary-eyebrow {
  margin: 0;
  color: var(--acid);
  font-family: var(--font-type);
  font-size: 15px;
  line-height: 1.2;
}

.summary-list {
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.summary-item {
  display: flex;
  align-items: flex-start;
  gap: 14px;
  color: var(--ink);
  font-size: 15px;
  line-height: 1.5;
}

.summary-num {
  flex: none;
  color: var(--orange);
  font-family: var(--font-type);
  font-size: 15px;
  line-height: 1.5;
}

/* Body on cream paper band */

.legal-body {
  display: grid;
  grid-template-columns: 280px minmax(0, 1fr);
  align-items: start;
  gap: 72px;
  padding-block: 88px 104px;
  background: var(--ink);
  color: var(--ink-dark);
}

.legal-body a:focus-visible {
  outline-color: var(--ink-dark);
  outline-offset: 2px;
}

.legal-aside {
  position: sticky;
  top: 32px;
  display: flex;
  flex-direction: column;
  gap: 32px;
}

.toc {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.toc-title {
  margin: 0;
  color: var(--orange-deep);
  font-family: var(--font-type);
  font-size: 14px;
  line-height: 1.2;
  text-transform: uppercase;
}

.toc-list {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.toc-link {
  display: flex;
  align-items: baseline;
  gap: 10px;
  color: var(--text-dark);
  font-size: 15px;
  line-height: 1.4;
  transition: color 180ms ease;
}

.toc-link:hover {
  color: var(--ink-dark);
  text-decoration: underline;
  text-underline-offset: 3px;
}

.toc-num {
  flex: none;
  color: var(--orange);
  font-family: var(--font-type);
  font-size: 13px;
}

.contact-card {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 20px;
  border: 2px solid var(--ink-dark);
  background: var(--paper);
  box-shadow: 7px 7px 0 var(--ink-dark);
}

.contact-title {
  margin: 0;
  font-size: 16px;
  font-weight: 700;
  line-height: 1.3;
}

.contact-body {
  margin: 0;
  color: var(--text-dark);
  font-size: 14px;
  line-height: 1.55;
}

.contact-body a,
.section-text a,
.section-list-item a {
  color: var(--ink-dark);
  font-weight: 600;
  text-decoration: underline;
  text-decoration-thickness: 1px;
  text-underline-offset: 3px;
  transition: color 180ms ease;
}

.contact-body a:hover,
.section-text a:hover,
.section-list-item a:hover {
  color: var(--orange-deep);
}

/* Article */

.legal-article {
  min-width: 0;
  max-width: 720px;
}

.legal-section {
  display: flex;
  flex-direction: column;
  gap: 16px;
  padding-block: 36px;
  scroll-margin-top: 32px;
}

.legal-section:first-child {
  padding-top: 0;
}

.legal-section + .legal-section {
  border-top: 1px solid rgb(11 10 9 / 20%);
}

.section-head {
  display: flex;
  align-items: baseline;
  gap: 16px;
}

.section-num {
  flex: none;
  color: var(--orange);
  font-family: var(--font-type);
  font-size: 18px;
  line-height: 1.2;
}

.section-title {
  margin: 0;
  font-size: 26px;
  font-weight: 700;
  line-height: 1.25;
}

.section-content {
  display: flex;
  flex-direction: column;
  gap: 14px;
  padding-left: 36px;
}

.section-text {
  margin: 0;
  color: var(--text-dark);
  font-size: 17px;
  line-height: 1.6;
}

.section-list {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding-left: 20px;
  list-style: square;
}

.section-list-item {
  color: var(--text-dark);
  font-size: 17px;
  line-height: 1.6;
}

.section-list-item::marker {
  color: var(--orange);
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
  .legal-page {
    --gutter: 32px;
  }

  .legal-hero {
    grid-template-columns: minmax(0, 1fr);
    gap: 40px;
    padding-block: 36px 64px;
  }

  .legal-body {
    grid-template-columns: minmax(0, 1fr);
    gap: 48px;
    padding-block: 64px 80px;
  }

  .legal-aside {
    position: static;
  }
}

@media (max-width: 760px) {
  .legal-page {
    --gutter: 18px;
  }

  .site-header {
    padding-block: 20px;
  }

  .site-nav {
    gap: 20px;
  }

  .nav-link {
    display: none;
  }

  .legal-hero {
    padding-block: 20px 56px;
  }

  .legal-lede {
    font-size: 17px;
  }

  .summary-card {
    padding: 22px;
    box-shadow: 7px 7px 0 var(--orange);
  }

  .legal-section {
    padding-block: 28px;
  }

  .section-head {
    gap: 12px;
  }

  .section-title {
    font-size: 22px;
  }

  .section-content {
    padding-left: 0;
  }

  .section-text,
  .section-list-item {
    font-size: 16px;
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
