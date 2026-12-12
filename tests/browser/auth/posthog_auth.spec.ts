import { test } from '@japa/runner'
import testUtils from '@adonisjs/core/services/test_utils'
import User from '#models/user'
import { UserFactory } from '#database/factories/user_factory'
import { useFakeGoogleOAuth } from '#tests/helpers/fake_google_oauth'
import { useFakePostHog } from '#tests/helpers/fake_posthog'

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
})
