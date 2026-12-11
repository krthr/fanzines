/*
|--------------------------------------------------------------------------
| Routes file
|--------------------------------------------------------------------------
|
| The routes file is used for defining the HTTP routes.
|
*/

import router from '@adonisjs/core/services/router'
import { controllers } from '#generated/controllers'
import { middleware } from '#start/kernel'
import { LOCALE_MATCHER } from '#values/locales'
import { SOCIAL_PROVIDER_MATCHER } from '#values/social_providers'

router.get('/health', ({ response }) => response.ok({ status: 'ok' })).as('health')

router.on('/').renderInertia('home', {}).as('home')
router.on('/editor').renderInertia('editor', {}).as('editor')
router.on('/templates').renderInertia('templates', {}).as('templates')
router.on('/plantillas').redirect('templates', {}, { status: 301 })
router.on('/guide').renderInertia('guide', {}).as('guide')
router.on('/guia').redirect('guide', {}, { status: 301 })
router.on('/como-hacer-un-fanzine').redirect('guide', {}, { status: 301 })
router.on('/privacy').renderInertia('legal/privacy', {}).as('privacy')
router.on('/terms').renderInertia('legal/terms', {}).as('terms')

router
  .group(() => {
    router.get('/login', [controllers.Sessions, 'create'])
    router.get('/signup', [controllers.Accounts, 'create'])
  })
  .use(middleware.guest())

router.delete('/logout', [controllers.Sessions, 'destroy']).use(middleware.auth())

router
  .group(() => {
    router.post('/oauth/:provider/redirect', [controllers.SocialAuth, 'redirect'])
    router.get('/oauth/:provider/callback', [controllers.SocialAuth, 'callback'])
  })
  .where('provider', SOCIAL_PROVIDER_MATCHER)

router
  .group(() => {
    router.on('/').redirect('home', {}, { status: 301 })
    router.on('/editor').redirect('editor', {}, { status: 301 })
    router.on('/templates').redirect('templates', {}, { status: 301 })
    router.on('/plantillas').redirect('templates', {}, { status: 301 })
    router.on('/guide').redirect('guide', {}, { status: 301 })
    router.on('/guia').redirect('guide', {}, { status: 301 })
    router.on('/como-hacer-un-fanzine').redirect('guide', {}, { status: 301 })
    router.on('/privacy').redirect('privacy', {}, { status: 301 })
    router.on('/terms').redirect('terms', {}, { status: 301 })
    router.on('/login').redirect('sessions.create', {}, { status: 301 })
    router.on('/signup').redirect('accounts.create', {}, { status: 301 })
  })
  .prefix('/es')

router.on('/en/how-to-make-a-zine').redirect('localized.guide', { locale: 'en' }, { status: 301 })
router.on('/fr/modeles').redirect('localized.templates', { locale: 'fr' }, { status: 301 })
router
  .on('/fr/comment-faire-un-fanzine')
  .redirect('localized.guide', { locale: 'fr' }, { status: 301 })
router.on('/pt-br/modelos').redirect('localized.templates', { locale: 'pt-br' }, { status: 301 })
router.on('/pt-br/guia').redirect('localized.guide', { locale: 'pt-br' }, { status: 301 })
router
  .on('/pt-br/como-fazer-um-fanzine')
  .redirect('localized.guide', { locale: 'pt-br' }, { status: 301 })

router
  .group(() => {
    router.on('/').renderInertia('home', {}).as('home')
    router.on('/editor').renderInertia('editor', {}).as('editor')
    router.on('/templates').renderInertia('templates', {}).as('templates')
    router.on('/guide').renderInertia('guide', {}).as('guide')
    router.on('/privacy').renderInertia('legal/privacy', {}).as('privacy')
    router.on('/terms').renderInertia('legal/terms', {}).as('terms')

    router
      .group(() => {
        router.get('/login', [controllers.Sessions, 'create'])
        router.get('/signup', [controllers.Accounts, 'create'])
      })
      .use(middleware.guest())

    router.delete('/logout', [controllers.Sessions, 'destroy']).use(middleware.auth())
  })
  .prefix('/:locale')
  .as('localized')
  .where('locale', LOCALE_MATCHER)
