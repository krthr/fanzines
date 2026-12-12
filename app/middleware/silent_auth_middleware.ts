import type { HttpContext } from '@adonisjs/core/http'
import type { NextFn } from '@adonisjs/core/types/http'

export default class SilentAuthMiddleware {
  async handle(ctx: HttpContext, next: NextFn) {
    await ctx.auth.check()
    // Logout clears the history key. Back must not restore a signed-in local draft.
    if (ctx.auth.user && (ctx.route?.name === 'editor' || ctx.route?.name === 'localized.editor')) {
      ctx.inertia.encryptHistory()
    }

    return next()
  }
}
