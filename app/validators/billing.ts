import vine from '@vinejs/vine'

const amounts = {
  currency: vine.enum(Intl.supportedValuesOf('currency')),
  annual: vine.number({ strict: true }).withoutDecimals().range([1, 99999999]),
  once: vine.number({ strict: true }).withoutDecimals().range([1, 99999999]),
}

export const proCatalogValidator = vine.create({
  default: vine.object(amounts),
  markets: vine.array(
    vine.object({
      countries: vine
        .array(
          vine
            .string()
            .regex(/^[A-Z]{2}$/)
            .notIn(['XX'])
        )
        .notEmpty()
        .distinct(),
      ...amounts,
    })
  ),
})

export const showProValidator = vine.create({
  headers: vine.object({
    'cf-ipcountry': vine.string().optional(),
  }),
})

export const createBillingCheckoutValidator = vine.create({
  headers: vine.object({
    'cf-ipcountry': vine.string().optional(),
    'cf-connecting-ip': vine.string().ipAddress().optional(),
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
  status: vine.string().nullable().optional(),
  billing_reason: vine.string().nullable().optional(),
  customer_id: vine.string().nullable().optional(),
  product_id: vine.string().nullable().optional(),
  subscription_id: vine.string().nullable().optional(),
  customer: vine
    .object({
      id: vine.string().nullable().optional(),
      email: vine.string().nullable().optional(),
      external_id: vine.string().nullable().optional(),
    })
    .nullable()
    .optional(),
})

export const polarSubscriptionWebhookDataValidator = vine.create({
  id: vine.string().minLength(1),
  status: vine.string().nullable().optional(),
  customer_id: vine.string().nullable().optional(),
  product_id: vine.string().nullable().optional(),
  current_period_end: vine.string().nullable().optional(),
  cancel_at_period_end: vine.boolean({ strict: true }).nullable().optional(),
  customer: vine
    .object({
      id: vine.string().nullable().optional(),
      email: vine.string().nullable().optional(),
      external_id: vine.string().nullable().optional(),
    })
    .nullable()
    .optional(),
})
