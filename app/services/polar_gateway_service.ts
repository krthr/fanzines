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
    const prices = params.prices.map(({ currency, amount }) => ({
      amount_type: 'fixed',
      price_currency: currency.toLowerCase(),
      price_amount: amount,
    }))
    const body = await this.#postJson(
      '/v1/checkouts/',
      {
        products: [params.productId],
        currency: prices[0].price_currency,
        prices: { [params.productId]: prices },
        customer_ip_address: params.customerIpAddress,
        external_customer_id: String(params.userId),
        customer_email: params.email,
        ...(params.name ? { customer_name: params.name } : {}),
        success_url: params.successUrl,
        locale: params.locale,
        metadata: {
          user_id: String(params.userId),
        },
      },
      'Polar checkout'
    )

    if (typeof body.id !== 'string' || typeof body.url !== 'string') {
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
    const body = await this.#postJson(
      '/v1/customer-sessions/',
      {
        external_customer_id: params.externalCustomerId,
        return_url: params.returnUrl,
      },
      'Polar customer portal'
    )

    if (typeof body.customer_portal_url !== 'string') {
      logger.error('Polar customer portal response missing customer_portal_url')
      throw new BillingUnavailableException()
    }

    let portalUrl: URL
    try {
      portalUrl = new URL(body.customer_portal_url)
    } catch {
      logger.error('Polar customer portal response returned an invalid customer_portal_url')
      throw new BillingUnavailableException()
    }

    portalUrl.searchParams.set('locale', params.locale)

    return {
      customerPortalUrl: portalUrl.toString(),
    }
  }

  async #postJson(
    path: string,
    payload: Record<string, unknown>,
    label: string
  ): Promise<Record<string, unknown>> {
    const token = billingConfig.accessToken
    if (!token) {
      logger.error({ endpoint: path }, 'Polar access token is not configured')
      throw new BillingUnavailableException()
    }

    let response: Response
    try {
      response = await fetch(`${billingConfig.apiBaseUrl}${path}`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'application/json',
          'Accept': 'application/json',
        },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      })
    } catch (error) {
      logger.error({ err: error }, `${label} request failed`)
      throw new BillingUnavailableException()
    }

    if (!response.ok) {
      logger.error({ status: response.status }, `${label} endpoint returned an error`)
      throw new BillingUnavailableException()
    }

    const body = await response.json().catch(() => null)
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      logger.error(`${label} response body is not a JSON object`)
      throw new BillingUnavailableException()
    }

    return body as Record<string, unknown>
  }
}
