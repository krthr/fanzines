import { test } from '@japa/runner'
import testUtils from '@adonisjs/core/services/test_utils'
import { UserFactory } from '#database/factories/user_factory'
import { useFakeGoogleOAuth } from '#tests/helpers/fake_google_oauth'

test.group('Google social authentication', (group) => {
  group.each.setup(() => testUtils.db().truncate())

  test('renders passwordless login and signup pages and switches between them', async ({
    visit,
    route,
  }) => {
    const page = await visit(route('sessions.create'))

    await page.assertPath(route('sessions.create'))
    await page.assertVisible(
      page.getByRole('button', { name: 'Continuar con Google', exact: true })
    )
    await page.assertElementsCount('input[type="password"]', 0)

    await page.getByRole('link', { name: 'Crear cuenta', exact: true }).click()

    await page.assertPath(route('accounts.create'))
    await page.assertVisible(
      page.getByRole('button', { name: 'Continuar con Google', exact: true })
    )
    await page.assertElementsCount('input[type="password"]', 0)
  })

  test('switches locales on login and signup pages', async ({ visit, route }) => {
    const page = await visit(route('sessions.create'))

    await page.getByRole('button', { name: 'Idioma: Español', exact: true }).click()
    await page.getByRole('menuitem', { name: 'English', exact: true }).click()

    await page.assertPath(route('localized.sessions.create', { locale: 'en' }))
    await page.assertVisible(
      page.getByRole('button', { name: 'Continue with Google', exact: true })
    )

    await page.getByRole('link', { name: 'Create an account', exact: true }).click()
    await page.assertPath(route('localized.accounts.create', { locale: 'en' }))
    await page.assertVisible(
      page.getByRole('button', { name: 'Continue with Google', exact: true })
    )
  })

  test('links to {linkName} from the login page')
    .with([
      { linkName: 'Terms of Use', targetRoute: 'localized.terms' as const },
      { linkName: 'Privacy Policy', targetRoute: 'localized.privacy' as const },
    ])
    .run(async ({ visit, route }, { linkName, targetRoute }) => {
      const page = await visit(route('localized.sessions.create', { locale: 'en' }))

      await page.getByRole('link', { name: linkName, exact: true }).click()
      await page.assertPath(route(targetRoute, { locale: 'en' }))
    })

  test('redirects guests from login to Google OAuth authorization endpoint', async ({
    visit,
    route,
    assert,
  }) => {
    const page = await visit(route('localized.sessions.create', { locale: 'en' }))
    let redirectedUrl = ''

    await page.route('https://accounts.google.com/**', async (intercepted) => {
      redirectedUrl = intercepted.request().url()
      await intercepted.fulfill({ status: 200, body: 'Google OAuth stub' })
    })

    await page.getByRole('button', { name: 'Continue with Google', exact: true }).click()
    await page.waitForURL('https://accounts.google.com/**')

    assert.include(redirectedUrl, 'https://accounts.google.com/o/oauth2/v2/auth')
    assert.include(redirectedUrl, 'client_id=test-google-client-id')
    assert.include(redirectedUrl, encodeURIComponent('/oauth/google/callback'))
  })

  test('persists a new user and linked Google identity on signup', async ({ visit, route, db }) => {
    useFakeGoogleOAuth({
      user: {
        id: 'google-new-1',
        name: 'Ada Zine',
        email: 'ada@example.com',
        emailVerificationState: 'verified',
      },
    })

    const page = await visit(route('localized.accounts.create', { locale: 'en' }))
    await page.getByRole('button', { name: 'Continue with Google', exact: true }).click()
    await page.assertPath(route('localized.home', { locale: 'en' }))

    await db.assertHas('users', { email: 'ada@example.com', full_name: 'Ada Zine' })
    await db.assertHas('social_identities', {
      provider: 'google',
      provider_user_id: 'google-new-1',
      email: 'ada@example.com',
    })
  })

  test('signs in a new Google user and redirects home', async ({ visit, route }) => {
    useFakeGoogleOAuth({
      user: {
        id: 'google-new-2',
        name: 'Grace Zine',
        email: 'grace@example.com',
        emailVerificationState: 'verified',
      },
    })

    const page = await visit(route('localized.accounts.create', { locale: 'en' }))
    await page.getByRole('button', { name: 'Continue with Google', exact: true }).click()

    await page.assertPath(route('localized.home', { locale: 'en' }))
    await page.assertVisible(page.getByRole('button', { name: 'Account', exact: true }))
  })

  test('logs in a returning Google user without creating a duplicate account', async ({
    visit,
    route,
    db,
  }) => {
    const existing = await UserFactory.merge({
      fullName: 'Returning Maker',
      email: 'returning@example.com',
    }).create()

    const socialUser = useFakeGoogleOAuth({
      user: {
        id: 'google-returning-1',
        name: 'Returning Maker',
        email: 'returning@example.com',
        emailVerificationState: 'verified',
      },
    })

    await existing.linkSocialIdentity('google', socialUser)

    const page = await visit(route('localized.sessions.create', { locale: 'en' }))
    await page.getByRole('button', { name: 'Continue with Google', exact: true }).click()

    await page.assertPath(route('localized.home', { locale: 'en' }))
    await page.assertVisible(page.getByRole('button', { name: 'Account', exact: true }))
    await db.assertCount('users', 1)
  })

  test('refuses sign-in when Google email belongs to an unlinked existing user', async ({
    visit,
    route,
    db,
  }) => {
    await UserFactory.merge({ email: 'taken@example.com' }).create()

    useFakeGoogleOAuth({
      user: {
        id: 'google-collision-1',
        name: 'Other Person',
        email: 'taken@example.com',
        emailVerificationState: 'verified',
      },
    })

    const page = await visit(route('localized.sessions.create', { locale: 'en' }))
    await page.getByRole('button', { name: 'Continue with Google', exact: true }).click()

    await page.assertPath(route('localized.sessions.create', { locale: 'en' }))
    await page.assertVisible(
      page.getByText('An account with this email address already exists.', { exact: true })
    )
    await db.assertCount('users', 1)
    await db.assertEmpty('social_identities')
  })

  test('refuses signup when Google email is not verified', async ({ visit, route, db }) => {
    useFakeGoogleOAuth({
      user: {
        id: 'google-unverified-1',
        name: 'Unverified User',
        email: 'unverified@example.com',
        emailVerificationState: 'unverified',
      },
    })

    const page = await visit(route('localized.accounts.create', { locale: 'en' }))
    await page.getByRole('button', { name: 'Continue with Google', exact: true }).click()

    await page.assertPath(route('localized.sessions.create', { locale: 'en' }))
    await page.assertVisible(
      page.getByText('Your Google account must have a verified email address.', { exact: true })
    )
    await db.assertEmpty('users')
  })

  test('flashes an error and strips OAuth query params when user cancels Google consent', async ({
    visit,
    route,
    assert,
  }) => {
    useFakeGoogleOAuth({
      accessDenied: true,
      callbackQuery: 'error=access_denied&state=secret-state&code=secret-code',
    })

    const page = await visit(route('localized.sessions.create', { locale: 'en' }))
    await page.getByRole('button', { name: 'Continue with Google', exact: true }).click()

    await page.assertPath(route('localized.sessions.create', { locale: 'en' }))
    assert.equal(new URL(page.url()).search, '')
    await page.assertVisible(page.getByText('You cancelled the Google sign-in.', { exact: true }))
  })

  test('flashes an error and strips OAuth query params when OAuth state mismatches', async ({
    visit,
    route,
    assert,
  }) => {
    useFakeGoogleOAuth({
      stateMisMatch: true,
      callbackQuery: 'state=tampered-state&code=secret-code',
    })

    const page = await visit(route('localized.sessions.create', { locale: 'en' }))
    await page.getByRole('button', { name: 'Continue with Google', exact: true }).click()

    await page.assertPath(route('localized.sessions.create', { locale: 'en' }))
    assert.equal(new URL(page.url()).search, '')
    await page.assertVisible(
      page.getByText('Your sign-in session expired. Please try again.', { exact: true })
    )
    await page.assertVisible(
      page.getByRole('button', { name: 'Continue with Google', exact: true })
    )
  })

  test('flashes an error and strips OAuth query params when Google returns a provider error', async ({
    visit,
    route,
    assert,
  }) => {
    useFakeGoogleOAuth({
      hasError: true,
      callbackQuery: 'error=server_error&state=secret-state',
    })

    const page = await visit(route('localized.sessions.create', { locale: 'en' }))
    await page.getByRole('button', { name: 'Continue with Google', exact: true }).click()

    await page.assertPath(route('localized.sessions.create', { locale: 'en' }))
    assert.equal(new URL(page.url()).search, '')
    await page.assertVisible(
      page.getByText('We could not complete the Google sign-in. Please try again.', { exact: true })
    )
    await page.assertVisible(
      page.getByRole('button', { name: 'Continue with Google', exact: true })
    )
  })

  test('redirects authenticated users away from login and signup', async ({
    visit,
    route,
    browserContext,
  }) => {
    const user = await UserFactory.create()
    await browserContext.loginAs(user)

    const loginPage = await visit(route('localized.sessions.create', { locale: 'en' }))
    await loginPage.assertPath(route('localized.home', { locale: 'en' }))

    const signupPage = await visit(route('localized.accounts.create', { locale: 'en' }))
    await signupPage.assertPath(route('localized.home', { locale: 'en' }))
  })

  test('logs out an authenticated user', async ({ visit, route, browserContext }) => {
    const user = await UserFactory.create()
    await browserContext.loginAs(user)

    const page = await visit(route('localized.home', { locale: 'en' }))
    await page.getByRole('button', { name: 'Account', exact: true }).click()
    await page.getByRole('menuitem', { name: 'Log out', exact: true }).click()

    await page.assertVisible(page.getByRole('link', { name: 'Log in', exact: true }))
    await page.assertVisible(page.getByText('You have been logged out.', { exact: true }))
  })

  test('records google as the last login method cookie after sign-in', async ({
    visit,
    route,
    browserContext,
    assert,
  }) => {
    useFakeGoogleOAuth({
      user: {
        id: 'google-last-used-1',
        name: 'Cookie Maker',
        email: 'cookie@example.com',
        emailVerificationState: 'verified',
      },
    })

    const page = await visit(route('localized.sessions.create', { locale: 'en' }))
    await page.getByRole('button', { name: 'Continue with Google', exact: true }).click()

    await page.assertPath(route('localized.home', { locale: 'en' }))
    assert.equal(await browserContext.getCookie('last_login_method'), 'google')
  })

  test('shows the last used badge on login when the cookie is set to google', async ({
    visit,
    route,
    browserContext,
  }) => {
    await browserContext.setCookie('last_login_method', 'google')

    const page = await visit(route('localized.sessions.create', { locale: 'en' }))

    await page.assertVisible(page.getByText('Last used', { exact: true }))
  })

  test('renders a single brand suffix in the title on {routeName} ({locale})')
    .with([
      {
        routeName: 'sessions.create' as const,
        locale: 'es' as const,
        expectedTitle: 'Iniciar sesión | Fanzines',
      },
      {
        routeName: 'accounts.create' as const,
        locale: 'es' as const,
        expectedTitle: 'Crear cuenta | Fanzines',
      },
      {
        routeName: 'localized.sessions.create' as const,
        locale: 'en' as const,
        expectedTitle: 'Log in | Fanzines',
      },
      {
        routeName: 'localized.accounts.create' as const,
        locale: 'en' as const,
        expectedTitle: 'Sign up | Fanzines',
      },
      {
        routeName: 'localized.sessions.create' as const,
        locale: 'fr' as const,
        expectedTitle: 'Connexion | Fanzines',
      },
      {
        routeName: 'localized.accounts.create' as const,
        locale: 'fr' as const,
        expectedTitle: 'Inscription | Fanzines',
      },
      {
        routeName: 'localized.sessions.create' as const,
        locale: 'pt-br' as const,
        expectedTitle: 'Entrar | Fanzines',
      },
      {
        routeName: 'localized.accounts.create' as const,
        locale: 'pt-br' as const,
        expectedTitle: 'Criar conta | Fanzines',
      },
    ])
    .run(async ({ visit, route }, row) => {
      const url =
        row.routeName === 'sessions.create' || row.routeName === 'accounts.create'
          ? route(row.routeName)
          : route(row.routeName, { locale: row.locale })

      const page = await visit(url)

      await page.assertTitle(row.expectedTitle)
    })

  test('omits public JSON-LD scripts on {routeName} ({locale})')
    .with([
      { routeName: 'sessions.create' as const, locale: 'es' as const },
      { routeName: 'accounts.create' as const, locale: 'es' as const },
      { routeName: 'localized.sessions.create' as const, locale: 'en' as const },
      { routeName: 'localized.accounts.create' as const, locale: 'en' as const },
    ])
    .run(async ({ visit, route }, row) => {
      const url =
        row.routeName === 'sessions.create' || row.routeName === 'accounts.create'
          ? route(row.routeName)
          : route(row.routeName, { locale: row.locale })

      const page = await visit(url)

      await page.assertNotExists('#fanzines-jsonld')
      await page.assertNotExists('#fanzines-graph-jsonld')
      await page.assertElementsCount('script[type="application/ld+json"]', 0)
    })
})
