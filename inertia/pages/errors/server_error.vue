<script setup lang="ts">
import { computed } from 'vue'
import { Head } from '@inertiajs/vue3'
import { Link } from '@adonisjs/inertia/vue'
import { useI18n } from '~/composables/use_i18n'
import FanzinesLayout from '~/layouts/fanzines.vue'
import Icon from '~/components/ui/icon.vue'
import { toLines } from '~/utils/text_lines'

defineOptions({ layout: FanzinesLayout })

const props = withDefaults(defineProps<{ status?: number }>(), { status: 500 })

const { t, locale } = useI18n()
const isEnglish = computed(() => locale.value === 'en')
</script>

<template>
  <Head :title="t('error.generic.headTitle')">
    <meta name="robots" content="noindex, nofollow" />
  </Head>

  <div class="error-page">
    <header class="site-header band">
      <Link v-if="isEnglish" class="brand" route="en.home" :aria-label="t('app.homeLabel')">
        <Icon class="brand-icon" name="i-lucide-scissors" aria-hidden="true" />
        <span>Fanzines</span>
      </Link>
      <Link v-else class="brand" route="home" :aria-label="t('app.homeLabel')">
        <Icon class="brand-icon" name="i-lucide-scissors" aria-hidden="true" />
        <span>Fanzines</span>
      </Link>
    </header>

    <main class="error-main band">
      <p class="error-tag">{{ t('error.generic.tag', { status: props.status }) }}</p>
      <h1 class="display error-title">
        <span v-for="line in toLines(t('error.generic.title'))" :key="line">{{ line }}</span>
      </h1>
      <p class="error-text">{{ t('error.generic.text') }}</p>
      <div class="error-actions">
        <Link v-if="isEnglish" class="button button-primary" route="en.editor">
          {{ t('error.create') }}
          <Icon class="button-icon" name="i-lucide-arrow-right" aria-hidden="true" />
        </Link>
        <Link v-else class="button button-primary" route="editor">
          {{ t('error.create') }}
          <Icon class="button-icon" name="i-lucide-arrow-right" aria-hidden="true" />
        </Link>
        <Link v-if="isEnglish" class="button button-paper" route="en.home">
          {{ t('error.home') }}
        </Link>
        <Link v-else class="button button-paper" route="home">
          {{ t('error.home') }}
        </Link>
      </div>
    </main>
  </div>
</template>

<style scoped>
.error-page {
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

.error-page a:focus-visible {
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

.site-header {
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

.error-main {
  display: flex;
  flex: 1;
  flex-direction: column;
  align-items: flex-start;
  justify-content: center;
  gap: 32px;
  padding-block: 48px 96px;
}

.error-tag {
  margin: 0;
  padding: 6px 12px;
  background: var(--acid);
  color: var(--ink-dark);
  font-family: var(--font-type);
  font-size: 15px;
  line-height: 1.2;
  transform: rotate(-2deg);
}

.error-title {
  font-size: clamp(3.5rem, 9vw, 6.5rem);
  line-height: 0.95;
}

.error-text {
  max-width: 520px;
  margin: 0;
  color: var(--muted);
  font-size: 20px;
  line-height: 1.5;
}

.error-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 20px;
}

.button {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  padding: 18px 28px;
  font-size: 17px;
  font-weight: 700;
  line-height: 1.25;
  transition:
    transform 180ms ease,
    box-shadow 180ms ease;
}

.button:hover {
  transform: translate(-3px, -3px);
  box-shadow: 4px 4px 0 var(--orange-deep);
}

.button:active {
  transform: translate(0, 0);
  box-shadow: 0 0 0 var(--orange-deep);
}

.button-icon {
  width: 18px;
  height: 18px;
}

.button-primary {
  background: var(--orange);
  color: var(--ink-dark);
}

.button-paper {
  background: var(--ink);
  color: var(--ink-dark);
}

@media (max-width: 760px) {
  .error-page {
    --gutter: 18px;
  }

  .site-header {
    padding-block: 20px;
  }

  .error-main {
    gap: 28px;
    padding-block: 24px 72px;
  }

  .error-text {
    font-size: 18px;
  }

  .error-actions {
    flex-direction: column;
    align-items: stretch;
    width: 100%;
  }

  .button {
    justify-content: center;
  }
}
</style>
