<script setup lang="ts">
import { useI18n } from '~/composables/use_i18n'
import LocalizedLink from '~/components/localized_link.vue'
import LocaleSwitch from '~/components/locale_switch.vue'
import Icon from '~/components/ui/icon.vue'

const { t } = useI18n()
</script>

<template>
  <footer class="mc-footer">
    <div class="mc-footer-inner">
      <div class="mc-footer-brand-group">
        <LocalizedLink to="home" class="mc-footer-brand">fanzines.app</LocalizedLink>
        <span class="mc-footer-by">
          {{ t('home.footer.by') }}
          <a href="https://krthr.co" target="_blank" rel="author me noopener noreferrer"
            >krthr.co</a
          >
        </span>
      </div>

      <div class="mc-footer-links">
        <LocalizedLink to="templates">{{ t('home.footer.templates') }}</LocalizedLink>
        <LocalizedLink to="guide">{{ t('home.footer.guide') }}</LocalizedLink>
        <LocalizedLink to="pro">{{ t('home.footer.pro') }}</LocalizedLink>
        <LocalizedLink to="privacy">{{ t('home.footer.privacy') }}</LocalizedLink>
        <LocalizedLink to="terms">{{ t('home.footer.terms') }}</LocalizedLink>
        <a
          class="mc-footer-repo"
          href="https://github.com/krthr/fanzines.app"
          target="_blank"
          rel="noopener noreferrer"
        >
          <Icon class="mc-footer-repo-icon" name="i-lucide-github" aria-hidden="true" />
          {{ t('home.footer.repo') }}
        </a>
        <a
          href="https://www.instagram.com/wilson__tovar/"
          target="_blank"
          rel="me noopener noreferrer"
        >
          Instagram
        </a>
        <LocaleSwitch variant="inline" />
      </div>
    </div>
  </footer>
</template>

<style scoped>
.mc-footer {
  margin-top: auto;
  border-top: 1px solid var(--mc-line);
  background: var(--mc-bg);
  color: var(--mc-ink);
  font-family: var(--mc-font-ui);
}

.mc-footer-inner {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 16px 28px;
  max-width: 1440px;
  margin-inline: auto;
  padding: 28px 48px;
}

.mc-footer-brand-group {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 8px 16px;
}

.mc-footer-brand {
  color: var(--mc-ink);
  font-family: var(--mc-font-display);
  font-size: 16px;
  font-weight: 700;
  letter-spacing: -0.02em;
}

.mc-footer-by {
  color: var(--mc-muted);
  font-size: 13px;
}

.mc-footer-by a {
  color: var(--mc-ink);
  font-weight: 500;
  text-decoration: underline;
  text-underline-offset: 3px;
}

.mc-footer-by a:hover {
  color: var(--mc-accent);
}

.mc-footer-links {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px 26px;
  color: var(--mc-muted);
  font-size: 14px;
  line-height: 1.3;
}

.mc-footer-links a {
  transition: color 160ms ease;
}

.mc-footer-links a:hover {
  color: var(--mc-ink);
}

.mc-footer a:focus-visible {
  outline: 2px solid var(--mc-accent);
  outline-offset: 3px;
  border-radius: 2px;
}

.mc-footer-repo {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.mc-footer-repo-icon {
  flex: none;
  width: 15px;
  height: 15px;
}

@media (max-width: 1024px) {
  .mc-footer-inner {
    padding: 24px 28px;
  }
}

@media (max-width: 760px) {
  .mc-footer-inner {
    flex-direction: column;
    align-items: flex-start;
    padding: 20px 18px;
    gap: 8px;
  }

  .mc-footer-brand-group {
    align-items: center;
    gap: 4px 14px;
  }

  .mc-footer-brand,
  .mc-footer-by a {
    display: inline-flex;
    min-height: 44px;
    align-items: center;
  }

  .mc-footer-links {
    gap: 2px 18px;
  }

  .mc-footer-links a {
    display: inline-flex;
    min-height: 44px;
    align-items: center;
  }
}
</style>
