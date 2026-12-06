import { computed } from 'vue'
import { usePage } from '@inertiajs/vue3'
import type { Data } from '@generated/data'
import { formatI18nMessage, type AppLocale, type I18nParams } from '~/i18n'

export function useI18n() {
  const page = usePage<Data.SharedProps>()

  const locale = computed<AppLocale>(() => (page.props.locale === 'en' ? 'en' : 'es'))
  const isEnglish = computed(() => locale.value === 'en')

  function t(key: string, data?: I18nParams | number): string {
    return formatI18nMessage(page.props.translations ?? {}, locale.value, key, data)
  }

  return {
    locale,
    isEnglish,
    t,
  }
}
