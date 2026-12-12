export type PolarEnvironment = 'sandbox' | 'production'

export type CheckoutPlanChoice = 'annual' | 'once'

export type PolarCheckoutRequest = {
  userId: number
  email: string
  name: string | null
  productId: string
  successUrl: string
}

export type PolarCheckoutSession = {
  id: string
  url: string
}

export type PolarCustomerPortalRequest = {
  externalCustomerId: string
  returnUrl: string
}

export type PolarCustomerPortalSession = {
  customerPortalUrl: string
}

export type PolarWebhookHeaders = {
  webhookId: string | undefined
  webhookTimestamp: string | undefined
  webhookSignature: string | undefined
}

export type PolarCustomerPayload = {
  id?: string | null
  email?: string | null
  external_id?: string | null
}

export type PolarOrderPayload = {
  id: string
  status?: string | null
  billing_reason?: string | null
  customer_id?: string | null
  product_id?: string | null
  subscription_id?: string | null
  customer?: PolarCustomerPayload | null
}

export type PolarSubscriptionPayload = {
  id: string
  status?: string | null
  customer_id?: string | null
  product_id?: string | null
  current_period_end?: string | null
  cancel_at_period_end?: boolean | null
  customer?: PolarCustomerPayload | null
}

export type PolarWebhookEvent =
  | { type: 'order.paid'; timestamp?: string; data: PolarOrderPayload }
  | { type: 'order.refunded'; timestamp?: string; data: PolarOrderPayload }
  | { type: 'subscription.active'; timestamp?: string; data: PolarSubscriptionPayload }
  | { type: 'subscription.updated'; timestamp?: string; data: PolarSubscriptionPayload }
  | { type: 'subscription.canceled'; timestamp?: string; data: PolarSubscriptionPayload }
  | { type: 'subscription.uncanceled'; timestamp?: string; data: PolarSubscriptionPayload }
  | { type: 'subscription.revoked'; timestamp?: string; data: PolarSubscriptionPayload }
  | { type: string; timestamp?: string; data: Record<string, unknown> }

export type PolarWebhookProcessResult = {
  applied: boolean
  reason?: 'duplicate' | 'ignored_event' | 'ignored_product' | 'unknown_user' | 'protected_lifetime'
}
