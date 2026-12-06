<script setup lang="ts">
import { useI18n } from '~/composables/use_i18n'
import { Link } from '@adonisjs/inertia/vue'
import Icon from '~/components/ui/icon.vue'

// Shared by the editor top bar and the SSR fallback in pages/editor.vue,
// so the static HTML and the hydrated editor show the same H1 and home link.
// Its styles live in fanzines.css for the same reason.
const { t, locale } = useI18n()
</script>

<template>
  <div class="ed-brand">
    <Link
      v-if="locale === 'en'"
      route="en.home"
      class="ed-brand-mark"
      :aria-label="t('app.homeLabel')"
    >
      <Icon class="ed-brand-icon" name="i-lucide-scissors" aria-hidden="true" />
    </Link>
    <Link v-else route="home" class="ed-brand-mark" :aria-label="t('app.homeLabel')">
      <Icon class="ed-brand-icon" name="i-lucide-scissors" aria-hidden="true" />
    </Link>
    <div class="ed-brand-text">
      <h1 class="ed-brand-name">
        {{ t('editor.brand.title') }}
      </h1>
      <p class="ed-brand-status">
        {{ t('editor.brand.status') }}
      </p>
    </div>
  </div>
</template>
