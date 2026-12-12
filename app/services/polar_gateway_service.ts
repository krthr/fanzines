import logger from '@adonisjs/core/services/logger'
import billingConfig from '#config/billing'
import BillingUnavailableException from '#exceptions/billing_unavailable_exception'
import type {
  PolarCheckoutRequest,
  PolarCheckoutSession,
  PolarCustomerPortalRequest,
  PolarCustomerPortalSession,
} from '../../types/billing.js'

const REQUEST_TIMEOUT_MS = 10_000

export default class PolarGatewayService {
  async createCheckout(params: PolarCheckoutRequest): Promise<PolarCheckoutSession> {
    const token = billingConfig.accessToken
    if (!token) {
      throw new BillingUnavailableException('Polar access token is not configured')
    }

    let response: Response
    try {
      response = await fetch(`${billingConfig.apiBaseUrl}/v1/checkouts/`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'application/json',
          'Accept': 'application/json',
        },
        body: JSON.stringify({
          products: [params.productId],
          external_customer_id: String(params.userId),
          customer_email: params.email,
          ...(params.name ? { customer_name: params.name } : {}),
          success_url: params.successUrl,
          metadata: {
            user_id: String(params.userId),
          },
        }),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      })
    } catch (error) {
      logger.error({ err: error }, 'Polar checkout request failed')
      throw new BillingUnavailableException()
    }

    if (!response.ok) {
      logger.error({ status: response.status }, 'Polar checkout endpoint returned an error')
      throw new BillingUnavailableException()
    }

    const body = (await response.json().catch(() => null)) as {
      id?: unknown
      url?: unknown
    } | null
    if (!body || typeof body.id !== 'string' || typeof body.url !== 'string') {
      logger.error('Polar checkout response missing id or url')
      throw new BillingUnavailableException()
    }

    return {
      id: body.id,
      url: body.url,
    }
  }

  async createCustomerPortalSession(
    params: PolarCustomerPortalRequest
  ): Promise<PolarCustomerPortalSession> {
    const token = billingConfig.accessToken
    if (!token) {
      throw new BillingUnavailableException('Polar access token is not configured')
    }

    let response: Response
    try {
      response = await fetch(`${billingConfig.apiBaseUrl}/v1/customer-sessions/`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'application/json',
          'Accept': 'application/json',
        },
        body: JSON.stringify({
          external_customer_id: params.externalCustomerId,
          return_url: params.returnUrl,
        }),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      })
    } catch (error) {
      logger.error({ err: error }, 'Polar customer portal session request failed')
      throw new BillingUnavailableException()
    }

    if (!response.ok) {
      logger.error({ status: response.status }, 'Polar customer portal endpoint returned an error')
      throw new BillingUnavailableException()
    }

    const body = (await response.json().catch(() => null)) as {
      customer_portal_url?: unknown
    } | null
    if (!body || typeof body.customer_portal_url !== 'string') {
      logger.error('Polar customer portal response missing customer_portal_url')
      throw new BillingUnavailableException()
    }

    return {
      customerPortalUrl: body.customer_portal_url,
    }
  }
}
