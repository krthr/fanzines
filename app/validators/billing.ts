import vine from '@vinejs/vine'
import { CountryCodes } from 'validator/lib/isISO31661Alpha2.js'
import billingConfig from '#config/billing'

const priceAmount = () => vine.number({ strict: true }).withoutDecimals().range([1, 99999999])
const marketPrices = () => ({
  currency: vine.enum(Intl.supportedValuesOf('currency')),
  annual: priceAmount(),
  once: priceAmount(),
})
const optionalNullableString = () => vine.string().nullable().optional()
const polarCustomer = () =>
  vine
    .object({
      id: optionalNullableString(),
      email: optionalNullableString(),
      external_id: optionalNullableString(),
    })
    .nullable()
    .optional()

export const proCatalogValidator = vine.create({
  default: vine.object(marketPrices()),
  markets: vine.array(
    vine.object({
      countries: vine
        .array(vine.enum([...CountryCodes]))
        .notEmpty()
        .distinct(),
      ...marketPrices(),
    })
  ),
})

export const showProValidator = vine.create({
  headers: vine.object({ 'cf-ipcountry': vine.string().optional() }),
})

export const createBillingCheckoutValidator = vine.create({
  headers: vine.object({
    'cf-ipcountry': vine.string().optional(),
    'cf-connecting-ip': vine
      .union([
        vine.union.if(() => billingConfig.trustCloudflareHeaders, vine.string().ipAddress()),
        vine.union.else(vine.string()),
      ])
      .optional(),
  }),
  expectedPrice: vine
    .object({
      currency: vine.string().fixedLength(3),
      amount: vine.number().positive().withoutDecimals(),
    })
    .optional(),
  plan: vine.enum(['annual', 'once'] as const),
})

export const polarWebhookEnvelopeValidator = vine.create({
  type: vine.string().minLength(1),
  timestamp: vine.string().optional(),
  data: vine.object({}).allowUnknownProperties(),
})

export const polarOrderWebhookDataValidator = vine.create({
  id: vine.string().minLength(1),
  status: optionalNullableString(),
  billing_reason: optionalNullableString(),
  customer_id: optionalNullableString(),
  product_id: optionalNullableString(),
  subscription_id: optionalNullableString(),
  customer: polarCustomer(),
})

export const polarSubscriptionWebhookDataValidator = vine.create({
  id: vine.string().minLength(1),
  status: optionalNullableString(),
  customer_id: optionalNullableString(),
  product_id: optionalNullableString(),
  current_period_end: optionalNullableString(),
  cancel_at_period_end: vine.boolean({ strict: true }).nullable().optional(),
  customer: polarCustomer(),
})
