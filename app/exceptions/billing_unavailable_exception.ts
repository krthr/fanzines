import { Exception } from '@adonisjs/core/exceptions'
import type { HttpContext } from '@adonisjs/core/http'

export default class BillingUnavailableException extends Exception {
  static status = 503
  static code = 'E_BILLING_UNAVAILABLE'

  constructor(message = 'Billing is temporarily unavailable') {
    super(message)
  }

  async handle(_error: this, ctx: HttpContext) {
    const localizedMessage = ctx.i18n.t('billing.errors.unavailable')
    if (!ctx.request.header('x-inertia') && ctx.request.accepts(['html', 'json']) === 'json') {
      // flow-allow exception-handling.md: JSON API callers expect a structured error payload
      return ctx.response.status(BillingUnavailableException.status).send({
        code: BillingUnavailableException.code,
        message: localizedMessage,
      })
    }

    ctx.session.flash('error', localizedMessage)
    return ctx.response.redirect().back()
  }
}
