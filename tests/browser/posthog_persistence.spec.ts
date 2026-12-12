import { test } from '@japa/runner'
import testUtils from '@adonisjs/core/services/test_utils'
import User from '#models/user'
import { UserFactory } from '#database/factories/user_factory'
import { captureBrowserAnalytics } from '#tests/helpers/browser_analytics'
import { useFakeGoogleOAuth } from '#tests/helpers/fake_google_oauth'

test.group('PostHog persistence', (group) => {
  group.each.setup(() => testUtils.db().truncate())
  // WebKit rejects the test server's port in the default cookie domain.
  group.each.setup(({ context }) =>
    context.browserContext.initiateSession({ domain: process.env.HOST })
  )

  test('persists anonymous identity in localStorage and cookie across reloads', async ({
    visit,
    browserContext,
    route,
    assert,
  }) => {
    const { received } = await captureBrowserAnalytics(browserContext)
    const page = await visit(route('localized.pro_pages.show', { locale: 'en' }))
    const firstView = await received('pro_page_viewed', 1)
    const guestDistinctId = String(firstView.distinct_id)
    assert.isNotEmpty(guestDistinctId)

    const rawLocalStorage = await page.evaluate(() => localStorage.getItem('ph_phc_test_posthog'))
    assert.isString(rawLocalStorage)
    assert.equal(JSON.parse(rawLocalStorage!).distinct_id, guestDistinctId)

    const cookies = await browserContext.cookies()
    assert.isNotEmpty(cookies.filter((cookie) => cookie.name === 'ph_phc_test_posthog'))

    await page.reload()
    const secondView = await received('pro_page_viewed', 2)
    assert.equal(secondView.distinct_id, guestDistinctId)
  })

  test('stitches guest activity to the new account across Google signup', async ({
    visit,
    browserContext,
    route,
    assert,
  }) => {
    const { received } = await captureBrowserAnalytics(browserContext)
    useFakeGoogleOAuth({
      user: {
        id: 'google-stitch-signup',
        email: 'stitch@example.com',
        name: 'Stitch Maker',
      },
    })

    const page = await visit(route('localized.pro_pages.show', { locale: 'en' }))
    const firstView = await received('pro_page_viewed', 1)
    const guestDistinctId = String(firstView.distinct_id)
    assert.isNotEmpty(guestDistinctId)

    await page.getByRole('link', { name: 'Sign up for Pro Annual', exact: true }).click()
    await page.getByRole('button', { name: 'Continue with Google', exact: true }).click()
    await page.assertPath(route('localized.pro_pages.show', { locale: 'en' }))

    const created = await User.findByOrFail('email', 'stitch@example.com')
    const identified = await received('$identify')
    assert.equal(identified.distinct_id, String(created.id))
    assert.equal(identified.$anon_distinct_id, guestDistinctId)
  })

  test('isolates two signed-in accounts on a shared browser without merging them', async ({
    visit,
    browserContext,
    route,
    assert,
  }) => {
    const { events, received } = await captureBrowserAnalytics(browserContext)
    const userA = await UserFactory.create()
    const userB = await UserFactory.create()

    await browserContext.loginAs(userA)
    const page = await visit(route('localized.editor', { locale: 'en' }))
    const firstOpen = await received('zine_editor_opened', 1)
    assert.equal(firstOpen.distinct_id, String(userA.id))

    // Simulate another user signing in on the same shared browser profile after session turnover.
    await browserContext.loginAs(userB)
    await page.reload()

    const secondOpen = await received('zine_editor_opened', 2)
    assert.equal(secondOpen.distinct_id, String(userB.id))

    const mergedIdentify = events.find(
      (entry) =>
        entry.event === '$identify' &&
        ((entry.properties.distinct_id === String(userB.id) &&
          entry.properties.$anon_distinct_id === String(userA.id)) ||
          (entry.properties.distinct_id === String(userA.id) &&
            entry.properties.$anon_distinct_id === String(userB.id)))
    )
    assert.isUndefined(mergedIdentify)
  })

  test('resets a stale signed-in identity when a guest loads a shared browser', async ({
    visit,
    browserContext,
    route,
    assert,
  }) => {
    const { received } = await captureBrowserAnalytics(browserContext)
    const user = await UserFactory.create()

    await browserContext.loginAs(user)
    const page = await visit(route('localized.pro_pages.show', { locale: 'en' }))
    const signedInView = await received('pro_page_viewed', 1)
    assert.equal(signedInView.distinct_id, String(user.id))

    // Clear auth session cookie without touching PostHog storage to simulate an expired session.
    await browserContext.clearCookies({ name: 'adonis-session' })
    await page.reload()

    const guestView = await received('pro_page_viewed', 2)
    assert.isString(guestView.distinct_id)
    assert.notEqual(guestView.distinct_id, String(user.id))
  })
})
