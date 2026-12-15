import { test } from '@japa/runner'
import testUtils from '@adonisjs/core/services/test_utils'
import { UserFactory } from '#database/factories/user_factory'
import { useFakeGoogleOAuth } from '#tests/helpers/fake_google_oauth'
import { captureBrowserAnalytics } from '#tests/helpers/browser_analytics'

test.group('PostHog persistence', (group) => {
  group.each.setup(() => testUtils.db().truncate())
  group.each.setup(({ context }) =>
    context.browserContext.initiateSession({ domain: process.env.HOST })
  )

  test('omits sensitive URL parameters from pageviews and initial person properties', async ({
    visit,
    route,
    browserContext,
    assert,
  }) => {
    const { received } = await captureBrowserAnalytics(browserContext)
    await visit(
      `${route('localized.home', { locale: 'en' })}?code=private-code&state=private-state&other=private-query#private-fragment`
    )
    const properties = await received('$pageview')
    assert.notInclude(JSON.stringify(properties), 'private-')
    assert.equal(properties.$pathname, '/en')
  })

  test('keeps the anonymous ID in local storage and a cookie across reloads', async ({
    visit,
    route,
    browserContext,
    assert,
  }) => {
    const { events, received } = await captureBrowserAnalytics(browserContext)
    const page = await visit(route('localized.home', { locale: 'en' }))
    const first = await received('$pageview')
    assert.isString(first.distinct_id)
    const key = 'ph_phc_test_posthog'
    await page.assertCookie(key)
    const cookies = await browserContext.cookies()
    const cookie = cookies.find(({ name }) => name === key)
    assert.equal(JSON.parse(decodeURIComponent(cookie!.value)).distinct_id, first.distinct_id)
    const stored = await page.evaluate((name) => localStorage.getItem(name), key)
    assert.equal(JSON.parse(stored!).distinct_id, first.distinct_id)

    events.length = 0
    await page.reload()
    const next = await received('$pageview')
    assert.equal(next.distinct_id, first.distinct_id)
  })

  test('links the anonymous ID to the account across Google sign-in', async ({
    visit,
    route,
    browserContext,
    assert,
  }) => {
    useFakeGoogleOAuth()
    const { events, received } = await captureBrowserAnalytics(browserContext)
    const page = await visit(route('localized.accounts.create', { locale: 'en' }))
    const guest = await received('$pageview')

    events.length = 0
    await page.getByRole('button', { name: 'Continue with Google', exact: true }).click()
    const identity = await received('$identify')
    const signedIn = await received('$pageview')
    assert.equal(identity.$anon_distinct_id, guest.distinct_id)
    assert.equal(identity.distinct_id, signedIn.distinct_id)
    assert.isTrue(signedIn.$is_identified)
  })

  test('clears the stored account before the next pageview on logout from {pageName}')
    .with([{ pageName: 'home' }, { pageName: 'dashboard' }])
    .run(async ({ visit, route, browserContext, assert }, { pageName }) => {
      const user = await UserFactory.create()
      await browserContext.loginAs(user)
      const { events, received } = await captureBrowserAnalytics(browserContext)
      const page = await visit(
        route(pageName === 'home' ? 'localized.home' : 'localized.zines.index', { locale: 'en' })
      )
      const signedIn = await received('$pageview')
      assert.strictEqual(signedIn.distinct_id, String(user.id))
      const key = 'ph_phc_test_posthog'
      await page.assertCookie(key)
      events.length = 0

      await page.getByRole('button', { name: 'Account', exact: true }).click()
      await page.getByRole('menuitem', { name: 'Log out', exact: true }).click()
      const login = page.getByRole('link', { name: 'Log in', exact: true })
      await page.assertVisible(login)

      // Logging out on home replaces the same URL. Check storage before another visit.
      await page.waitForFunction(
        (name) => {
          const stored = JSON.parse(localStorage.getItem(name) ?? 'null')
          return stored?.$user_state === 'anonymous'
        },
        key,
        { timeout: 5000 }
      )
      await page.assertCookie(key)
      const cookies = await browserContext.cookies()
      const cookie = cookies.find(({ name }) => name === key)
      const cookieId = JSON.parse(decodeURIComponent(cookie!.value)).distinct_id
      const stored = await page.evaluate((name) => localStorage.getItem(name), key)
      assert.notEqual(cookieId, signedIn.distinct_id)
      assert.equal(JSON.parse(stored!).distinct_id, cookieId)

      if (pageName === 'home') await login.click()
      const guest = await received('$pageview')
      assert.isFalse(guest.$is_identified)
      assert.strictEqual(guest.distinct_id, cookieId)
    })

  test('drops the stored account before the first pageview after session expiry', async ({
    visit,
    route,
    browserContext,
    assert,
  }) => {
    const user = await UserFactory.create()
    await browserContext.loginAs(user)
    const { events, received } = await captureBrowserAnalytics(browserContext)
    const page = await visit(route('localized.home', { locale: 'en' }))
    const signedIn = await received('$pageview')
    assert.strictEqual(signedIn.distinct_id, String(user.id))

    await browserContext.clearCookies({ name: 'adonis-session' })
    events.length = 0
    await page.reload()
    const guest = await received('$pageview')
    assert.isFalse(guest.$is_identified)
    assert.notEqual(guest.distinct_id, signedIn.distinct_id)
  })
})
