<script setup lang="ts">
import { computed } from 'vue'
import { Head, usePage } from '@inertiajs/vue3'
import { Form } from '@adonisjs/inertia/vue'
import { useI18n } from '~/composables/use_i18n'
import LocalizedLink from '~/components/localized_link.vue'
import LocaleSwitch from '~/components/locale_switch.vue'
import Icon from '~/components/ui/icon.vue'
import { toLines } from '~/utils/text_lines'

defineProps<{
  mode: 'login' | 'signup'
}>()

const { t } = useI18n()
const page = usePage()
const lastLoginMethod = computed(() => page.props.lastLoginMethod)

const TERMS_TOKEN = '__TERMS__'
const PRIVACY_TOKEN = '__PRIVACY__'

const legalNoticeParts = computed(() =>
  t('auth.google.legal', {
    terms: TERMS_TOKEN,
    privacy: PRIVACY_TOKEN,
  }).split(new RegExp(`(${TERMS_TOKEN}|${PRIVACY_TOKEN})`))
)
</script>

<template>
  <Head :title="t(`auth.${mode}.headTitle`)">
    <meta name="robots" content="noindex, nofollow" />
  </Head>

  <div class="auth-page">
    <header class="site-header band">
      <LocalizedLink to="home" class="brand" :aria-label="t('app.homeLabel')">
        <Icon class="brand-icon" name="i-lucide-scissors" aria-hidden="true" />
        <span>Fanzines</span>
      </LocalizedLink>

      <LocaleSwitch class="header-lang" short />
    </header>

    <main class="auth-main band">
      <section class="auth-card" :aria-labelledby="`auth-${mode}-title`">
        <p class="auth-tag">{{ t(`auth.${mode}.tag`) }}</p>

        <h1 :id="`auth-${mode}-title`" class="display auth-title">
          <span v-for="line in toLines(t(`auth.${mode}.title`))" :key="line">{{ line }}</span>
        </h1>

        <p class="auth-subtitle">{{ t(`auth.${mode}.subtitle`) }}</p>

        <Form
          v-slot="{ processing }"
          route="social_auth.redirect"
          :params="{ provider: 'google' }"
          class="auth-form"
        >
          <div class="provider-wrap">
            <button type="submit" class="google-button" :disabled="processing">
              <svg class="google-mark" viewBox="0 0 24 24" aria-hidden="true">
                <path
                  fill="#4285F4"
                  d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47a5.53 5.53 0 0 1-2.4 3.63v3h3.88c2.27-2.09 3.54-5.17 3.54-8.87Z"
                />
                <path
                  fill="#34A853"
                  d="M12 24c3.24 0 5.95-1.07 7.94-2.91l-3.88-3c-1.08.72-2.45 1.15-4.06 1.15-3.12 0-5.77-2.11-6.72-4.95H1.28v3.1A12 12 0 0 0 12 24Z"
                />
                <path
                  fill="#FBBC05"
                  d="M5.28 14.29A7.2 7.2 0 0 1 4.9 12c0-.79.14-1.56.38-2.29V6.61H1.28a12 12 0 0 0 0 10.78l4-3.1Z"
                />
                <path
                  fill="#EA4335"
                  d="M12 4.76c1.76 0 3.34.61 4.58 1.8l3.44-3.44C17.95 1.19 15.24 0 12 0A12 12 0 0 0 1.28 6.61l4 3.1c.95-2.84 3.6-4.95 6.72-4.95Z"
                />
              </svg>
              <span>{{
                processing ? t('auth.google.redirecting') : t('auth.google.continue')
              }}</span>
            </button>

            <span v-if="lastLoginMethod === 'google'" class="last-used-badge">
              {{ t('auth.google.lastUsed') }}
            </span>
          </div>
        </Form>

        <p class="auth-note">{{ t('auth.google.note') }}</p>

        <p class="auth-legal">
          <template v-for="(part, index) in legalNoticeParts" :key="index">
            <LocalizedLink v-if="part === TERMS_TOKEN" to="terms" class="auth-legal-link">
              {{ t('legal.terms.seo.title') }}
            </LocalizedLink>
            <LocalizedLink v-else-if="part === PRIVACY_TOKEN" to="privacy" class="auth-legal-link">
              {{ t('legal.privacy.seo.title') }}
            </LocalizedLink>
            <template v-else>{{ part }}</template>
          </template>
        </p>

        <p class="auth-switch">
          <span>{{ t(`auth.${mode}.switchPrompt`) }}</span>
          <LocalizedLink :to="mode === 'login' ? 'signup' : 'login'" class="auth-switch-link">
            {{ t(`auth.${mode}.switchAction`) }}
          </LocalizedLink>
        </p>
      </section>
    </main>
  </div>
</template>

<style scoped>
.auth-page {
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

.auth-page a:focus-visible,
.auth-page button:focus-visible {
  outline: 3px solid var(--acid);
  outline-offset: 4px;
}

.band {
  padding-inline: max(var(--gutter), calc((100% - var(--content)) / 2));
}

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

.header-lang {
  color: var(--muted);
  font-size: 15px;
  font-weight: 600;
}

.auth-main {
  display: flex;
  flex: 1;
  align-items: center;
  justify-content: center;
  padding-block: 32px 88px;
}

.auth-card {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 24px;
  width: min(460px, 100%);
  padding: 40px 36px;
  border: 2px solid var(--ink);
  background: var(--ed-canvas);
  box-shadow: 10px 10px 0 var(--orange);
}

.auth-tag {
  margin: 0;
  padding: 6px 12px;
  background: var(--acid);
  color: var(--ink-dark);
  font-family: var(--font-type);
  font-size: 14px;
  line-height: 1.2;
  transform: rotate(-2deg);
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

.auth-title {
  font-size: clamp(2.75rem, 6vw, 4rem);
  line-height: 0.95;
}

.auth-subtitle {
  margin: 0;
  color: var(--muted);
  font-size: 17px;
  line-height: 1.5;
}

.auth-form {
  width: 100%;
  margin-top: 8px;
}

.provider-wrap {
  position: relative;
  width: 100%;
}

.google-button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 12px;
  width: 100%;
  padding: 16px 24px;
  border: 2px solid var(--ink-dark);
  background: var(--paper);
  box-shadow: 4px 4px 0 var(--orange-deep);
  color: var(--ink-dark);
  font-size: 16px;
  font-weight: 700;
  line-height: 1.25;
  cursor: pointer;
  transition:
    transform 180ms ease,
    box-shadow 180ms ease,
    background 180ms ease;
}

.google-button:hover:not(:disabled) {
  background: #fff;
  transform: translate(-2px, -2px);
  box-shadow: 6px 6px 0 var(--orange-deep);
}

.google-button:active:not(:disabled) {
  transform: translate(3px, 3px);
  box-shadow: 0 0 0 var(--orange-deep);
}

.google-button:disabled {
  opacity: 0.7;
  cursor: wait;
}

.google-mark {
  width: 20px;
  height: 20px;
  flex: none;
}

.last-used-badge {
  position: absolute;
  top: -12px;
  right: 12px;
  padding: 3px 8px;
  border: 1px solid var(--ink-dark);
  background: var(--acid);
  color: var(--ink-dark);
  font-family: var(--font-type);
  font-size: 12px;
  line-height: 1.2;
  transform: rotate(2deg);
}

.auth-note {
  margin: 0;
  color: var(--muted);
  font-size: 14px;
  line-height: 1.5;
}

.auth-legal {
  margin: -12px 0 0;
  color: var(--muted);
  font-size: 13px;
  line-height: 1.5;
}

.auth-legal-link {
  color: var(--ink);
  text-decoration: underline;
  text-underline-offset: 3px;
}

.auth-legal-link:hover {
  color: var(--acid);
}

.auth-switch {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  width: 100%;
  margin: 0;
  padding-top: 20px;
  border-top: 1px solid var(--line);
  color: var(--muted);
  font-size: 15px;
}

.auth-switch-link {
  color: var(--ink);
  font-weight: 700;
  text-decoration: underline;
  text-underline-offset: 4px;
}

.auth-switch-link:hover {
  color: var(--acid);
}

@media (max-width: 760px) {
  .auth-page {
    --gutter: 18px;
  }

  .site-header {
    padding-block: 20px;
  }

  .auth-main {
    padding-block: 16px 64px;
  }

  .auth-card {
    padding: 28px 22px;
    box-shadow: 7px 7px 0 var(--orange);
  }
}
</style>
