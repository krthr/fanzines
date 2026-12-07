import { test } from '@japa/runner'
import testUtils from '@adonisjs/core/services/test_utils'
import Role from '#models/role'
import { UserFactory } from '#database/factories/user_factory'
import { Roles } from '#values/roles'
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

  test('signs up a new user with Google and logs them in', async ({ visit, route, db }) => {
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
    await page.assertVisible(page.getByRole('button', { name: 'Log out', exact: true }))

    await db.assertHas('users', { email: 'ada@example.com', full_name: 'Ada Zine' })
    await db.assertHas('social_identities', {
      provider: 'google',
      provider_user_id: 'google-new-1',
      email: 'ada@example.com',
    })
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
    await page.assertVisible(page.getByRole('button', { name: 'Log out', exact: true }))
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

  test('logs out an authenticated user and shows the last used badge on login', async ({
    visit,
    route,
  }) => {
    useFakeGoogleOAuth({
      user: {
        id: 'google-logout-1',
        name: 'Logout Maker',
        email: 'logout@example.com',
        emailVerificationState: 'verified',
      },
    })

    const page = await visit(route('localized.sessions.create', { locale: 'en' }))
    await page.getByRole('button', { name: 'Continue with Google', exact: true }).click()
    await page.assertPath(route('localized.home', { locale: 'en' }))

    await page.getByRole('button', { name: 'Log out', exact: true }).click()
    await page.assertVisible(page.getByRole('link', { name: 'Log in', exact: true }))
    await page.assertVisible(page.getByText('You have been logged out.', { exact: true }))

    await page.getByRole('link', { name: 'Log in', exact: true }).click()
    await page.assertPath(route('localized.sessions.create', { locale: 'en' }))
    await page.assertVisible(page.getByText('Last used', { exact: true }))
  })

  test('clears cached admin permissions in Inertia props after logout', async ({
    visit,
    route,
    browserContext,
    assert,
  }) => {
    await testUtils.db().seed()
    const adminRole = await Role.findByOrFail('name', Roles.ADMIN)
    const adminUser = await UserFactory.create()
    await adminUser.assignRole(adminRole)
    await browserContext.loginAs(adminUser)

    const page = await visit(route('localized.home', { locale: 'en' }))
    const postLogoutResponsePromise = page.waitForResponse(
      (res) =>
        res.request().method() === 'GET' &&
        res.headers()['x-inertia'] === 'true' &&
        new URL(res.url()).pathname === route('localized.home', { locale: 'en' })
    )

    await page.getByRole('button', { name: 'Log out', exact: true }).click()
    const postLogoutResponse = await postLogoutResponsePromise
    const payload = (await postLogoutResponse.json()) as {
      props: { user?: unknown; userPermissions?: string[] }
    }

    assert.isUndefined(payload.props.user)
    assert.deepEqual(payload.props.userPermissions, [])
  })
})
