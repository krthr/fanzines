import { test } from '@japa/runner'
import testUtils from '@adonisjs/core/services/test_utils'
import User from '#models/user'
import { UserFactory } from '#database/factories/user_factory'
import { useFakeGoogleOAuth } from '#tests/helpers/fake_google_oauth'
import { useFakePostHog } from '#tests/helpers/fake_posthog'
import { captureBrowserAnalytics } from '#tests/helpers/browser_analytics'

test.group('PostHog auth lifecycle tracking', (group) => {
  group.each.setup(() => testUtils.db().truncate())

  test('captures user_signed_up for a new Google account', async ({ visit, route, assert }) => {
    const fakePostHog = useFakePostHog()
    useFakeGoogleOAuth({
      user: {
        id: 'google-ph-signup',
        email: 'signup@example.com',
        name: 'New Maker',
      },
    })

    const page = await visit(route('accounts.create'))
    await page.getByRole('button', { name: 'Continuar con Google', exact: true }).click()
    await page.assertPath(route('home'))

    const created = await User.findByOrFail('email', 'signup@example.com')
    const event = fakePostHog.events.find((entry) => entry.event === 'user_signed_up')

    assert.exists(event)
    assert.equal(event!.distinctId, String(created.id))
    assert.deepEqual(event!.options, { process_person_profile: true })
    assert.equal(event!.properties?.provider, 'google')
  })

  test('captures user_logged_in for a returning Google account', async ({
    visit,
    route,
    assert,
  }) => {
    const fakePostHog = useFakePostHog()
    const fakeUser = useFakeGoogleOAuth({
      user: {
        id: 'google-ph-login',
        email: 'returning@example.com',
        name: 'Returning Maker',
      },
    })

    const user = await UserFactory.merge({ email: 'returning@example.com' }).create()
    await user.linkSocialIdentity('google', fakeUser)

    const page = await visit(route('sessions.create'))
    await page.getByRole('button', { name: 'Continuar con Google', exact: true }).click()
    await page.assertPath(route('home'))

    const event = fakePostHog.events.find((entry) => entry.event === 'user_logged_in')

    assert.exists(event)
    assert.equal(event!.distinctId, String(user.id))
    assert.deepEqual(event!.options, { process_person_profile: true })
    assert.equal(event!.properties?.provider, 'google')
  })

  test('captures user_logged_out when a signed-in user logs out', async ({
    visit,
    route,
    browserContext,
    assert,
  }) => {
    const fakePostHog = useFakePostHog()
    const user = await UserFactory.merge({ fullName: 'Logout Maker' }).create()
    await browserContext.loginAs(user)

    const page = await visit(route('localized.home', { locale: 'en' }))
    await page.getByRole('button', { name: 'Account', exact: true }).click()
    await page.getByRole('menuitem', { name: 'Log out', exact: true }).click()
    await page.assertVisible(page.getByText('You have been logged out.', { exact: true }))

    const event = fakePostHog.events.find((entry) => entry.event === 'user_logged_out')

    assert.exists(event)
    assert.equal(event!.distinctId, String(user.id))
  })

  test('keeps a stable identified distinct_id across visits for signed-in creators without browser analytics storage', async ({
    visit,
    route,
    browserContext,
    assert,
  }) => {
    const { received } = await captureBrowserAnalytics(browserContext)
    const user = await UserFactory.merge({ fullName: 'Returning Maker' }).create()
    await browserContext.loginAs(user)

    const firstVisit = await visit(route('localized.editor', { locale: 'en' }))
    await firstVisit.setViewportSize({ width: 1440, height: 900 })
    await firstVisit.getByRole('button', { name: 'Start blank', exact: true }).click()
    await firstVisit.getByRole('button', { name: 'Text', exact: true }).click()
    const firstEdit = await received('zine_first_edit', 1)

    const secondVisit = await visit(route('localized.editor', { locale: 'en' }))
    await secondVisit.setViewportSize({ width: 1440, height: 900 })
    await secondVisit.getByRole('button', { name: 'Text', exact: true }).click()
    const secondEdit = await received('zine_first_edit', 2)

    assert.equal(firstEdit.distinct_id, String(user.id))
    assert.isTrue(firstEdit.$is_identified)
    assert.isTrue(firstEdit.signed_in)

    assert.equal(secondEdit.distinct_id, String(user.id))
    assert.isTrue(secondEdit.$is_identified)
    assert.isTrue(secondEdit.signed_in)

    const state = await browserContext.storageState()
    const posthogCookies = state.cookies.filter((cookie) => /posthog|ph_/i.test(cookie.name))
    const posthogLocalStorage = state.origins.flatMap((origin) =>
      origin.localStorage.filter((entry) => /posthog|ph_/i.test(entry.name))
    )
    assert.isEmpty(posthogCookies)
    assert.isEmpty(posthogLocalStorage)
  })

  test('resets browser PostHog identity on logout from home so subsequent guest edits stay anonymous', async ({
    visit,
    route,
    browserContext,
    assert,
  }) => {
    const { received } = await captureBrowserAnalytics(browserContext)
    const user = await UserFactory.merge({ fullName: 'Shared Browser Maker' }).create()
    await browserContext.loginAs(user)

    const page = await visit(route('localized.home', { locale: 'en' }))
    await page.setViewportSize({ width: 1440, height: 900 })
    const signedInPageview = await received('$pageview')
    assert.equal(signedInPageview.distinct_id, String(user.id))
    assert.isTrue(signedInPageview.$is_identified)

    await page.getByRole('button', { name: 'Account', exact: true }).click()
    await page.getByRole('menuitem', { name: 'Log out', exact: true }).click()
    await page.assertVisible(page.getByText('You have been logged out.', { exact: true }))

    await page.getByRole('link', { name: 'Make my zine', exact: true }).click()
    await page.assertPath(route('localized.editor', { locale: 'en' }))
    await page.getByRole('button', { name: 'Start blank', exact: true }).click()
    await page.getByRole('button', { name: 'Text', exact: true }).click()

    const guestEdit = await received('zine_first_edit')
    assert.notEqual(guestEdit.distinct_id, String(user.id))
    assert.isFalse(guestEdit.$is_identified)
    assert.isFalse(guestEdit.signed_in)

    const postLogoutEditorOpen = await received('zine_editor_opened')
    assert.notEqual(postLogoutEditorOpen.distinct_id, String(user.id))
    assert.isFalse(postLogoutEditorOpen.$is_identified)
  })
})
