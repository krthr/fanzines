import type { HttpContext } from '@adonisjs/core/http'

export default class AccountsController {
  async create({ i18n, inertia, request, session }: HttpContext) {
    session.put('auth_locale', i18n.locale)

    return inertia.render('auth/signup', {
      lastLoginMethod: request.cookie('last_login_method') as string | undefined,
    })
  }
}
