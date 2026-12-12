import { readFile } from 'node:fs/promises'
import type { I18n } from '@adonisjs/i18n'
import billingConfig from '#config/billing'
import { proCatalogValidator } from '#validators/billing'
import type { CheckoutPlanChoice, ProMarket, ProPrice } from '../../types/billing.js'

// Polar's charge units differ from Intl display defaults for currencies such as COP.
// https://github.com/polarsource/polar/blob/main/server/packages/currency/src/polar_currency/__init__.py
const ZERO_DECIMAL_CURRENCIES = new Set([
  'BIF',
  'CLP',
  'DJF',
  'GNF',
  'JPY',
  'KMF',
  'KRW',
  'MGA',
  'PYG',
  'RWF',
  'VND',
  'VUV',
  'XAF',
  'XOF',
  'XPF',
])

export default class ProPricing {
  private constructor(
    private readonly prices: ProMarket,
    private readonly fallback: ProMarket
  ) {}

  static async forCountry(country?: string) {
    // Read the same live catalog when displaying prices and when starting checkout.
    const contents = await readFile(billingConfig.pricingFile, 'utf8')
    const catalog = await proCatalogValidator.validate(JSON.parse(contents)).catch((cause) => {
      // A broken catalog is a server error, not invalid input from the buyer.
      throw new Error('Invalid Pro pricing catalog', { cause })
    })
    const markets = new Map<string, typeof catalog.default>()
    for (const market of catalog.markets) {
      for (const code of market.countries) {
        if (markets.has(code)) throw new Error(`Duplicate Pro pricing country: ${code}`)
        markets.set(code, market)
      }
    }

    const market =
      billingConfig.trustCloudflareHeaders && country ? markets.get(country) : undefined
    return new ProPricing(market ?? catalog.default, catalog.default)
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
