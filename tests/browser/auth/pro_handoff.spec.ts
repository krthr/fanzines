import { test } from '@japa/runner'
import testUtils from '@adonisjs/core/services/test_utils'
import { UserFactory } from '#database/factories/user_factory'
import { useFakeGoogleOAuth } from '#tests/helpers/fake_google_oauth'

test.group('Guest Pro plan handoff', (group) => {
  group.each.setup(() => testUtils.db().truncate())

  test('returns to the selected {plan} card after Google sign-in')
    .with([
      {
        plan: 'annual',
        name: 'Pro Annual',
        viewport: { width: 1280, height: 800 },
      },
      {
        plan: 'once',
        name: 'Pro Lifetime',
        viewport: { width: 390, height: 844 },
      },
    ])
    .run(async ({ visit, route, assert }, { plan, name, viewport }) => {
      const identity = useFakeGoogleOAuth({ callbackQuery: 'code=private&state=private' })
      if (plan === 'once') {
        const user = await UserFactory.merge({ email: identity.email! }).create()
        await user.linkSocialIdentity('google', identity)
      }

      const pro = route('localized.pro_pages.show', { locale: 'en' })
      const page = await visit(pro)
      await page.setViewportSize(viewport)
      let checkoutStarted = false
      await page.route('**/billing/checkout', (request) => {
        checkoutStarted = true
        return request.abort()
      })
      await page.getByRole('link', { name: `Sign up for ${name}`, exact: true }).click()
      await page.assertPath(route('localized.accounts.create', { locale: 'en' }))
      const review = page.getByText(`After signing in, you can review ${name} before checkout.`, {
        exact: true,
      })
      await page.assertVisible(review)
      if (plan === 'once') {
        await page.getByRole('link', { name: 'Log in', exact: true }).click()
        await page.assertPath(route('localized.sessions.create', { locale: 'en' }))
        await page.assertVisible(review)
      }

      await page.getByRole('button', { name: 'Continue with Google', exact: true }).click()
      await page.assertPath(pro)
      assert.equal(new URL(page.url()).search, '')
      const card = page.getByTestId(`plan-card-${plan}`)
      await page.assertVisible(card.getByText('Selected', { exact: true }))
      await page.assertVisible(
        card.getByRole('button', { name: 'Continue to checkout', exact: true })
      )
      await page.locator('article[aria-current="true"]:focus').waitFor({ timeout: 5000 })
      assert.isFalse(checkoutStarted)

      await page.reload()
      await page.assertNotExists(page.getByText('Selected', { exact: true }))
    })

  test('keeps the choice across language and account switches and returns to unprefixed Pro', async ({
    visit,
    route,
  }) => {
    useFakeGoogleOAuth()
    const page = await visit(route('localized.pro_pages.show', { locale: 'en' }))
    await page.getByRole('link', { name: 'Sign up for Pro Annual', exact: true }).click()
    await page.assertPath(route('localized.accounts.create', { locale: 'en' }))
    await page.getByRole('link', { name: 'Log in', exact: true }).click()
    await page.assertPath(route('localized.sessions.create', { locale: 'en' }))
    await page.getByRole('button', { name: 'Language: English', exact: true }).click()
    await page.getByRole('menuitem', { name: 'Español', exact: true }).click()
    await page.assertPath(route('sessions.create'))
    await page.getByRole('link', { name: 'Crear cuenta', exact: true }).click()
    await page.assertPath(route('accounts.create'))
    await page.getByRole('button', { name: 'Continuar con Google', exact: true }).click()
    await page.assertPath(route('pro_pages.show'))
    await page.assertVisible(
      page.getByTestId('plan-card-annual').getByText('Elegido', { exact: true })
    )
  })

  test('cancelling consent drops the plan before a normal login', async ({ visit, route }) => {
    const google = { accessDenied: true }
    useFakeGoogleOAuth(google)
    const page = await visit(route('localized.pro_pages.show', { locale: 'en' }))
    await page.getByRole('link', { name: 'Sign up for Pro Lifetime', exact: true }).click()
    const signIn = page.getByRole('button', { name: 'Continue with Google', exact: true })
    await signIn.click()
    await page.assertVisible(page.getByText('You cancelled the Google sign-in.', { exact: true }))
    google.accessDenied = false
    await signIn.click()
    await page.assertPath(route('localized.home', { locale: 'en' }))
  })

  test('a new login supersedes an abandoned Pro sign-in', async ({
    visit,
    route,
    browserContext,
  }) => {
    useFakeGoogleOAuth()
    const page = await visit(route('pro_pages.show'))
    await page.getByRole('link', { name: 'Crear cuenta para Pro Anual', exact: true }).click()
    const callback = route('social_auth.callback', { provider: 'google' })
    await browserContext.route(
      `**${callback}`,
      (request) => request.fulfill({ contentType: 'text/html', body: 'OAuth interrupted' }),
      { times: 1 }
    )
    await page.getByRole('button', { name: 'Continuar con Google', exact: true }).click()
    await page.assertPath(callback)

    const login = await visit(route('sessions.create'))
    await login.getByRole('button', { name: 'Continuar con Google', exact: true }).click()
    await login.assertPath(route('home'))
  })

  test('ignores unknown plans and arbitrary return URLs on the signup page', async ({
    visit,
    route,
  }) => {
    useFakeGoogleOAuth()
    const page = await visit(`${route('accounts.create')}?plan=other&next=https://example.com`)
    await page.getByRole('button', { name: 'Continuar con Google', exact: true }).click()
    await page.assertPath(route('home'))
  })

  test('keeps the intended zines page for an ordinary login', async ({ visit, route }) => {
    useFakeGoogleOAuth()
    const zines = route('localized.zines.index', { locale: 'fr' })
    const page = await visit(zines)
    await page.getByRole('button', { name: 'Continuer avec Google', exact: true }).click()
    await page.assertPath(zines)
  })
})
