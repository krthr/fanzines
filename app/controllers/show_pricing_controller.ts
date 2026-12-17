import type { HttpContext } from '@adonisjs/core/http'
import { urlFor } from '@adonisjs/core/services/url_builder'
import ProPricing from '#pricing/pro_pricing'
import {
  FREE_MAX_ASSET_BYTES_PER_USER,
  FREE_MAX_ZINES_PER_USER,
  PRO_MAX_ASSET_BYTES_PER_USER,
  PRO_MAX_ZINES_PER_USER,
} from '#values/zine_limits'

export default class ShowPricingController {
  async handle({ response }: HttpContext) {
    const { default: baseline, markets } = await ProPricing.catalog()
    const plansUrl = urlFor(
      'localized.pro_pages.show',
      { locale: 'en' },
      { prefixUrl: 'https://fanzines.app' }
    )
    const rows = markets.map(
      ({ countries, pricing }) =>
        `| ${countries.join(', ')} | ${pricing.currency} | ${pricing.decimal('annual')} | ${pricing.decimal('once')} |`
    )

    response.header('Content-Type', 'text/markdown; charset=utf-8')
    response.header('Cache-Control', 'public, max-age=3600')
    return `# Fanzines pricing

## Free — ${baseline.currency} 0

The editor, templates and all exports are free without sign-up or watermarks. Export a printable A4 PDF, digital reading PDF, social carousel ZIP or editable .fanzine file.
With a free account you can save ${FREE_MAX_ZINES_PER_USER} cloud zines, store ${FREE_MAX_ASSET_BYTES_PER_USER / 1024 ** 2} MB of images and share links to a branded public reader.

## Pro

- Pro Annual — ${baseline.currency} ${baseline.decimal('annual')} per year, renews until canceled.
- Pro Lifetime — ${baseline.currency} ${baseline.decimal('once')} one-time payment.

Both plans include ${PRO_MAX_ZINES_PER_USER} cloud zines, ${PRO_MAX_ASSET_BYTES_PER_USER / 1024 ** 3} GB of image storage and an unbranded public reader. Buying Lifetime does not cancel an existing annual subscription.

## Regional prices

The [Pro page](${plansUrl}) shows the price for your country. Countries outside the listed markets use the default price.

| Country codes | Currency | Pro Annual (per year) | Pro Lifetime (once) |
| --- | --- | ---: | ---: |
| Default | ${baseline.currency} | ${baseline.decimal('annual')} | ${baseline.decimal('once')} |
${rows.join('\n')}

## Zero Lock-In

When Pro ends, existing cloud zines stay editable, published links stay online and you can still export .fanzine files. Free branding and limits return. Only new drafts or image uploads above those limits pause.
`
  }
}
