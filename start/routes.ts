/*
|--------------------------------------------------------------------------
| Routes file
|--------------------------------------------------------------------------
|
| The routes file is used for defining the HTTP routes.
|
*/

import router from '@adonisjs/core/services/router'

router.get('/health', ({ response }) => response.ok({ status: 'ok' })).as('health')

router.on('/').renderInertia('home', {}).as('home')
router.on('/editor').renderInertia('editor', {}).as('editor')

router
  .group(() => {
    router.on('/').renderInertia('home', {}).as('home')
    router.on('/editor').renderInertia('editor', {}).as('editor')
  })
  .prefix('/en')
  .as('en')
