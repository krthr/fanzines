/*
|--------------------------------------------------------------------------
| Routes file
|--------------------------------------------------------------------------
|
| The routes file is used for defining the HTTP routes.
|
*/

import { middleware } from '#start/kernel'
import { controllers } from '#generated/controllers'
import router from '@adonisjs/core/services/router'

router.get('/health', ({ response }) => response.ok({ status: 'ok' })).as('health')
router.get('/sitemap.xml', [controllers.Sitemap]).as('sitemap')

router.on('/').renderInertia('home', {}).as('home')
router.on('/editor').renderInertia('editor', {}).as('editor')

router
  .group(() => {
    router.on('/').renderInertia('home', {}).as('home')
    router.on('/editor').renderInertia('editor', {}).as('editor')
  })
  .prefix('/en')
  .as('en')

router
  .group(() => {
    router.get('signup', [controllers.NewAccount, 'create'])
    router.post('signup', [controllers.NewAccount, 'store'])

    router.get('login', [controllers.Session, 'create'])
    router.post('login', [controllers.Session, 'store'])
  })
  .use(middleware.guest())

router
  .group(() => {
    router.on('/dashboard').renderInertia('dashboard', {}).as('dashboard')
    router.post('logout', [controllers.Session, 'destroy'])
  })
  .use(middleware.auth())
