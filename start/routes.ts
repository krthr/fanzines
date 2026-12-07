/*
|--------------------------------------------------------------------------
| Routes file
|--------------------------------------------------------------------------
|
| The routes file is used for defining the HTTP routes.
|
*/

import router from '@adonisjs/core/services/router'
import { LOCALE_MATCHER } from '#values/locales'

router.get('/health', ({ response }) => response.ok({ status: 'ok' })).as('health')

router.on('/').renderInertia('home', {}).as('home')
router.on('/editor').renderInertia('editor', {}).as('editor')

router
  .group(() => {
    router.on('/').redirect('home', {}, { status: 301 })
    router.on('/editor').redirect('editor', {}, { status: 301 })
  })
  .prefix('/es')

router
  .group(() => {
    router.on('/').renderInertia('home', {}).as('home')
    router.on('/editor').renderInertia('editor', {}).as('editor')
  })
  .prefix('/:locale')
  .as('localized')
  .where('locale', LOCALE_MATCHER)
