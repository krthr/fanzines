<script setup lang="ts">
import { computed } from 'vue'
import { usePage } from '@inertiajs/vue3'
import { Form, Link } from '@adonisjs/inertia/vue'
import { useI18n } from '~/composables/use_i18n'
import LocalizedLink from '~/components/localized_link.vue'
import LocaleSwitch from '~/components/locale_switch.vue'
import Guard from '~/utils/permissions.vue'

withDefaults(
  defineProps<{
    active?: 'home' | 'zines' | 'templates' | 'guide' | 'pro' | 'legal' | 'auth' | 'error' | 'admin'
    howHref?: string
    showNav?: boolean
    showAuth?: boolean
  }>(),
  {
    active: 'home',
    howHref: undefined,
    showNav: true,
    showAuth: true,
  }
)

const emit = defineEmits<{
  howClick: [event: MouseEvent]
}>()

const { t, locale, currentLocale } = useI18n()
const page = usePage()
const user = computed(() => page.props.user)
</script>

<template>
  <header class="mc-header">
    <div class="mc-header-inner">
      <LocalizedLink to="home" class="mc-brand" :aria-label="t('app.homeLabel')">
        fanzines.app
      </LocalizedLink>

      <nav v-if="showNav" class="mc-nav" :aria-label="t('home.nav.label')">
        <LocalizedLink
          to="templates"
          class="mc-nav-link"
          :class="{ 'is-active': active === 'templates' }"
          :aria-current="active === 'templates' ? 'page' : undefined"
        >
          {{ t('home.nav.templates') }}
        </LocalizedLink>

        <LocalizedLink
          to="guide"
          class="mc-nav-link mc-nav-guide"
          :class="{ 'is-active': active === 'guide' }"
          :aria-current="active === 'guide' ? 'page' : undefined"
        >
          {{ t('home.nav.guide') }}
        </LocalizedLink>

        <LocalizedLink
          to="pro"
          class="mc-nav-link"
          :class="{ 'is-active': active === 'pro' }"
          :aria-current="active === 'pro' ? 'page' : undefined"
        >
          {{ t('home.nav.pro') }}
        </LocalizedLink>

        <a
          v-if="howHref"
          class="mc-nav-link mc-nav-how"
          :href="howHref"
          @click="emit('howClick', $event)"
        >
          {{ t('home.nav.how') }}
        </a>

        <LocaleSwitch class="mc-nav-lang" short />

        <template v-if="showAuth">
          <template v-if="user">
            <LocalizedLink
              to="zines"
              class="mc-nav-link"
              :class="{ 'is-active': active === 'zines' }"
              :aria-current="active === 'zines' ? 'page' : undefined"
            >
              {{ t('zines.nav.myFanzines') }}
            </LocalizedLink>

            <Guard for="admin.moderateZines">
              <Link
                route="admin_zine_publications.index"
                class="mc-nav-link"
                :class="{ 'is-active': active === 'admin' }"
                :aria-current="active === 'admin' ? 'page' : undefined"
              >
                {{ t('zines.nav.moderation') }}
              </Link>
            </Guard>

            <Form
              v-if="currentLocale?.isDefault"
              v-slot="{ processing }"
              route="sessions.destroy"
              class="mc-nav-auth-form"
            >
              <button type="submit" class="mc-nav-auth-link" :disabled="processing">
                {{ t('auth.nav.logout') }}
              </button>
            </Form>
            <Form
              v-else
              v-slot="{ processing }"
              route="localized.sessions.destroy"
              :params="{ locale }"
              class="mc-nav-auth-form"
            >
              <button type="submit" class="mc-nav-auth-link" :disabled="processing">
                {{ t('auth.nav.logout') }}
              </button>
            </Form>
          </template>
          <LocalizedLink
            v-else
            to="login"
            class="mc-nav-auth-link"
            :class="{ 'is-active': active === 'auth' }"
          >
            {{ t('auth.nav.login') }}
          </LocalizedLink>
        </template>

        <LocalizedLink to="editor" class="mc-nav-cta">
          {{ t('home.nav.editor') }}
        </LocalizedLink>
      </nav>

      <div v-else class="mc-nav">
        <LocaleSwitch class="mc-nav-lang" short />
      </div>
    </div>
  </header>
</template>

<style scoped>
.mc-header {
  position: relative;
  z-index: 20;
  border-bottom: 1px solid var(--mc-line);
  background: var(--mc-bg);
  color: var(--mc-ink);
  font-family: var(--mc-font-ui);
}

.mc-header-inner {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 0 24px;
  max-width: 1440px;
  min-height: 64px;
  margin-inline: auto;
  padding-inline: 48px;
}

.mc-brand {
  flex: none;
  color: var(--mc-ink);
  font-family: var(--mc-font-display);
  font-size: 20px;
  font-weight: 700;
  letter-spacing: -0.02em;
  line-height: 1;
}

.mc-brand:focus-visible,
.mc-nav-link:focus-visible,
.mc-nav-auth-link:focus-visible,
.mc-nav-cta:focus-visible {
  outline: 2px solid var(--mc-accent);
  outline-offset: 3px;
  border-radius: 2px;
}

.mc-nav {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0 28px;
}

.mc-nav-link,
.mc-nav-auth-link {
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--mc-ink);
  font-size: 15px;
  font-weight: 400;
  line-height: 1.2;
  cursor: pointer;
  transition: color 160ms ease;
}

.mc-nav-link:hover,
.mc-nav-auth-link:hover {
  color: var(--mc-accent);
}

.mc-nav-link.is-active,
.mc-nav-auth-link.is-active {
  font-weight: 600;
}

.mc-nav-auth-form {
  display: inline-flex;
}

.mc-nav-lang {
  color: var(--mc-muted);
  font-size: 14px;
  font-weight: 600;
}

.mc-nav-cta {
  display: inline-flex;
  flex: none;
  align-items: center;
  justify-content: center;
  padding: 9px 14px;
  border-radius: 4px;
  background: var(--mc-ink);
  color: #ffffff;
  font-size: 14px;
  font-weight: 600;
  line-height: 1.2;
  transition: background 160ms ease;
}

.mc-nav-cta:hover {
  background: var(--mc-mat);
}

@media (max-width: 1024px) {
  .mc-header-inner {
    padding-inline: 28px;
  }

  .mc-nav {
    column-gap: 20px;
  }
}

@media (max-width: 760px) {
  .mc-header-inner {
    min-height: 60px;
    padding-block: 6px;
    padding-inline: 14px;
    column-gap: 8px;
  }

  .mc-brand {
    display: inline-flex;
    min-height: 44px;
    align-items: center;
    font-size: 18px;
  }

  .mc-nav {
    column-gap: 8px;
  }

  .mc-nav-link,
  .mc-nav-auth-link {
    display: inline-flex;
    min-height: 44px;
    align-items: center;
    padding-inline: 4px;
    font-size: 14px;
  }

  .mc-nav-how {
    display: none;
  }

  .mc-nav-cta {
    min-height: 44px;
    padding: 10px 12px;
    font-size: 13px;
  }
}

@media (max-width: 520px) {
  nav.mc-nav {
    width: 100%;
    justify-content: space-between;
  }

  .mc-nav-cta {
    position: absolute;
    top: 6px;
    right: 14px;
  }
}
</style>
