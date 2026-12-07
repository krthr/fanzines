import type { HttpContext } from '@adonisjs/core/http'
import type { NextFn } from '@adonisjs/core/types/http'
import { AuthorizationResponse, errors } from '@adonisjs/bouncer'
import { permissions, type PermissionKey } from '#start/permissions'

/**
 * Middleware to authorize an HTTP request against a
 * permission key. Accepts a single permission or an
 * array (OR — passes if the user has any of the
 * listed permissions).
 */
export default class AuthorizeMiddleware {
  /**
   * Creates the denial response. Override in a subclass
   * to customize the error message or status code.
   */
  protected createAccessDeniedResponse() {
    return AuthorizationResponse.deny('Access denied', 403)
  }

  /**
   * Accepts a single permission key or an array.
   * An array is treated as OR — passes if the user
   * holds any of the listed permissions.
   */
  async handle(ctx: HttpContext, next: NextFn, ability: PermissionKey | PermissionKey[]) {
    const user = ctx.auth.user
    if (!user) {
      throw new errors.E_AUTHORIZATION_FAILURE(this.createAccessDeniedResponse())
    }

    /**
     * Resolve the user's access once. The Access instance
     * is cached on the entity, so subsequent checks within
     * the same request are free.
     */
    const access = await permissions.createAccessFor(user)
    const allowed = Array.isArray(ability)
      ? ability.some((a) => access.allows(a))
      : access.allows(ability)

    if (!allowed) {
      throw new errors.E_AUTHORIZATION_FAILURE(this.createAccessDeniedResponse())
    }
    return next()
  }
}
