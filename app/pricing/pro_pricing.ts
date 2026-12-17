import { readFile, stat } from 'node:fs/promises'
import type { I18n } from '@adonisjs/i18n'
import { cloudflareConfig } from '#config/app'
import billingConfig from '#config/billing'
import { proCatalogValidator } from '#validators/billing'
import type { CheckoutPlanChoice, ProMarket, ProPrice } from '../../types/billing.js'

// Polar's charge units differ from Intl display defaults for currencies such as COP.
// https://github.com/polarsource/polar/blob/main/server/packages/currency/src/polar_currency/__init__.py
const ZERO_DECIMAL_CURRENCIES = new Set(
  'BIF CLP DJF GNF JPY KMF KRW MGA PYG RWF VND VUV XAF XOF XPF'.split(' ')
)

let cachedCatalog: {
  href: string
  mtimeNs: bigint
  size: bigint
  defaultMarket: ProMarket
  markets: Map<string, ProMarket>
} | null = null

export default class ProPricing {
  private constructor(
    private readonly prices: ProMarket,
    private readonly fallback: ProMarket
  ) {}

  static async forCountry(country?: string) {
    const href = billingConfig.pricingFile.href
    const { mtimeNs, size } = await stat(billingConfig.pricingFile, { bigint: true })
    if (
      !cachedCatalog ||
      cachedCatalog.href !== href ||
      cachedCatalog.mtimeNs !== mtimeNs ||
      cachedCatalog.size !== size
    ) {
      const contents = await readFile(billingConfig.pricingFile, 'utf8')
      const catalog = await proCatalogValidator.validate(JSON.parse(contents)).catch((cause) => {
        throw new Error('Invalid Pro pricing catalog', { cause })
      })
      const markets = new Map<string, ProMarket>()
      for (const market of catalog.markets) {
        for (const code of market.countries) {
          if (markets.has(code)) throw new Error(`Duplicate Pro pricing country: ${code}`)
          markets.set(code, market)
        }
      }
      cachedCatalog = { href, mtimeNs, size, defaultMarket: catalog.default, markets }
    }

    const market =
      cloudflareConfig.trustHeaders && country ? cachedCatalog.markets.get(country) : undefined
    return new ProPricing(market ?? cachedCatalog.defaultMarket, cachedCatalog.defaultMarket)
  }

  price(plan: CheckoutPlanChoice): ProPrice {
    return { currency: this.prices.currency, amount: this.prices[plan] }
  }

  checkoutPrices(plan: CheckoutPlanChoice): [ProPrice, ...ProPrice[]] {
    const price = this.price(plan)
    if (price.currency === this.fallback.currency) return [price]
    // Polar requires the organization's default currency even for ad-hoc prices.
    return [price, { currency: this.fallback.currency, amount: this.fallback[plan] }]
  }

  format(amount: number, i18n: I18n) {
    const { currency } = this.prices
    const digits = ZERO_DECIMAL_CURRENCIES.has(currency) ? 0 : 2
    return i18n.formatCurrency(amount / 10 ** digits, {
      currency,
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
      trailingZeroDisplay: 'stripIfInteger',
    })
  }
}
