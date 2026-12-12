import { test } from '@japa/runner'
import testUtils from '@adonisjs/core/services/test_utils'
import { captureBrowserAnalytics } from '#tests/helpers/browser_analytics'
import { setupPublishedZine } from '#tests/helpers/zine_fixtures'
import { useFakeGoogleOAuth } from '#tests/helpers/fake_google_oauth'
import { UserFactory } from '#database/factories/user_factory'
import { seedDraftZinesForUser } from '#tests/helpers/entitlement_fixtures'
import { FREE_MAX_ZINES_PER_USER } from '#values/zine_limits'

test.group('Creator analytics', (group) => {
  group.each.setup(() => testUtils.db().truncate())
  // WebKit rejects the test server's port in the default cookie domain.
  group.each.setup(({ context }) =>
    context.browserContext.initiateSession({ domain: process.env.HOST })
  )

  test('counts the first edit and a second distinct page without sending draft content', async ({
    visit,
    browserContext,
    route,
    assert,
  }) => {
    const { events, received } = await captureBrowserAnalytics(browserContext)
    const page = await visit(route('localized.editor', { locale: 'en' }))
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.getByRole('button', { name: 'Start blank', exact: true }).click()
    const add = page.getByRole('button', { name: 'Text', exact: true })
    await add.click()
    await page.getByLabel('Edit the zine text', { exact: true }).fill('Private draft content')
    await page.getByTestId('page-tile-p1').click()
    await add.click()

    const secondPageEdited = await received('zine_second_page_edited')
    assert.equal(secondPageEdited.page_id, 'p1')
    const firstEdit = await received('zine_first_edit')
    assert.equal(firstEdit.page_id, 'front-cover')
    const introChoice = await received('zine_intro_choice')
    assert.equal(introChoice.choice, 'blank')
    assert.lengthOf(
      events.filter(({ event }) => event === 'zine_first_edit'),
      1
    )
    assert.notInclude(JSON.stringify(events), 'Private draft content')
  })

  test('counts direct paper and color edits without crediting pages styled in bulk', async ({
    visit,
    browserContext,
    route,
    assert,
  }) => {
    const { received } = await captureBrowserAnalytics(browserContext)
    const page = await visit(route('localized.editor', { locale: 'en' }))
    await page.setViewportSize({ width: 1440, height: 900 })
    await page
      .getByRole('radiogroup', { name: 'Page paper texture', exact: true })
      .getByText('Kraft', { exact: true })
      .click()
    await page.getByRole('button', { name: 'Apply to all pages', exact: true }).click()
    await page.getByTestId('page-tile-p2').click()
    await page
      .getByRole('radiogroup', { name: 'Page background color', exact: true })
      .getByRole('radio', { name: 'Ink black', exact: true })
      .click({ force: true })

    const first = await received('zine_first_edit')
    const second = await received('zine_second_page_edited')
    assert.equal(first.page_id, 'front-cover')
    assert.equal(second.page_id, 'p2')
  })

  test('keeps both activation milestones unique when the editor is reset', async ({
    visit,
    browserContext,
    route,
    assert,
  }) => {
    const { events, received } = await captureBrowserAnalytics(browserContext)
    const page = await visit(route('localized.editor', { locale: 'en' }))
    await page.setViewportSize({ width: 1440, height: 900 })
    const add = page.getByRole('button', { name: 'Text', exact: true })
    await add.click()
    await page.getByTestId('page-tile-p1').click()
    await add.click()
    await received('zine_second_page_edited')

    page.once('dialog', (dialog) => dialog.accept())
    await page.getByRole('button', { name: 'Reset zine', exact: true }).click()
    await received('zine_reset_confirmed')
    await add.click()
    await page.getByTestId('page-tile-p2').click()
    await add.click()
    await page.getByTestId('page-tile-p3').click()
    await page.getByRole('button', { name: 'Shape', exact: true }).click()
    await page.getByRole('menuitem', { name: 'Circle', exact: true }).click()
    await received('zine_shape_element_added')
    assert.lengthOf(
      events.filter(({ event }) => event === 'zine_first_edit'),
      1
    )
    assert.lengthOf(
      events.filter(({ event }) => event === 'zine_second_page_edited'),
      1
    )
  })

  test('counts a completed read once and attributes a subsequent edit to the reader', async ({
    visit,
    browserContext,
    route,
    assert,
  }) => {
    const { events, received } = await captureBrowserAnalytics(browserContext)
    const { publication } = await setupPublishedZine()
    const page = await visit(route('published_zines.show', { publicId: publication.publicId }))
    await page.setViewportSize({ width: 1440, height: 900 })
    const next = page.getByRole('button', { name: 'Next spread', exact: true })
    for (let turn = 0; turn < 4; turn++) await next.click()
    await page.getByRole('button', { name: 'Previous spread', exact: true }).click()
    await next.click()
    await page.getByTestId('reader-branding-badge').click()
    await page.getByRole('button', { name: 'Text', exact: true }).click()
    const createdFromReader = await received('zine_created_from_reader')
    assert.equal(createdFromReader.origin, 'reader')
    const readerCreateClicked = await received('zine_reader_create_clicked')
    assert.equal(readerCreateClicked.surface, 'reader')
    assert.lengthOf(
      events.filter(({ event }) => event === 'zine_reader_completed'),
      1
    )
  })

  test('distinguishes loading a remix from editing it', async ({
    visit,
    browserContext,
    route,
    assert,
  }) => {
    const { events, received } = await captureBrowserAnalytics(browserContext)
    const { publication } = await setupPublishedZine({ allowDownloadFanzine: true })
    const page = await visit(route('published_zines.show', { publicId: publication.publicId }))
    await page.getByTestId('reader-remix-btn').click()
    await page.assertVisible(page.getByTestId('active-page'))
    await received('zine_remix_completed')
    assert.isFalse(events.some(({ event }) => event === 'zine_first_edit'))
    await page.getByRole('button', { name: 'Text', exact: true }).click()
    const createdFromReader = await received('zine_created_from_reader')
    assert.equal(createdFromReader.origin, 'remix')
    const remixStarted = await received('zine_remix_started')
    assert.isTrue(remixStarted.remix_enabled)
  })

  test('lets authors read and remix their own zine without counting a reader conversion', async ({
    visit,
    browserContext,
    route,
    assert,
  }) => {
    const { events, received } = await captureBrowserAnalytics(browserContext)
    const { author, publication } = await setupPublishedZine({ allowDownloadFanzine: true })
    await browserContext.loginAs(author)
    const page = await visit(route('published_zines.show', { publicId: publication.publicId }))
    await page.setViewportSize({ width: 1440, height: 900 })
    const next = page.getByRole('button', { name: 'Next spread', exact: true })
    for (let turn = 0; turn < 4; turn++) await next.click()
    await page.getByRole('button', { name: 'Remix', exact: true }).click()
    await page.assertInputValue(page.getByTestId('editor-title-input'), publication.title)
    await page.getByRole('button', { name: 'Text', exact: true }).click()
    const edit = await received('zine_first_edit')
    assert.isTrue(edit.signed_in)
    assert.notEqual(edit.origin, 'remix')
    assert.isEmpty(
      events.filter(
        ({ event }) =>
          event.startsWith('zine_reader_') ||
          event.startsWith('zine_remix_') ||
          event === 'zine_created_from_reader'
      )
    )
  })

  test('attributes a copied share link without sending the unlisted URL as a custom property', async ({
    visit,
    route,
    browserContext,
    assert,
  }) => {
    const { received } = await captureBrowserAnalytics(browserContext)
    const { author, zine, publication } = await setupPublishedZine()
    // Keep the system clipboard untouched, including on headless CI.
    await browserContext.addInitScript(() => {
      Object.defineProperty(navigator, 'clipboard', {
        value: {
          text: '',
          async writeText(text: string) {
            this.text = text
          },
          async readText() {
            return this.text
          },
        },
      })
    })
    await browserContext.loginAs(author)
    const page = await visit(route('localized.zines.edit', { locale: 'en', id: zine.id }))
    await page.getByTestId('editor-share-btn').click()
    await page.getByTestId('copy-share-link').click()
    await page.assertVisible(page.getByText('Link copied to clipboard', { exact: true }))
    const copied = await received('zine_share_link_copied')
    assert.equal(copied.zine_id, zine.id)
    assert.notInclude(JSON.stringify(copied), publication.publicId)
  })

  test('tracks the guest Pro choice and Google sign-in intent before leaving for consent', async ({
    visit,
    route,
    browserContext,
    assert,
  }) => {
    const { received } = await captureBrowserAnalytics(browserContext)
    useFakeGoogleOAuth({ accessDenied: true })
    const page = await visit(route('localized.pro_pages.show', { locale: 'en' }))
    await page.getByRole('link', { name: 'Sign up for Pro Annual', exact: true }).click()
    await page.getByRole('button', { name: 'Continue with Google', exact: true }).click()
    await page.assertVisible(page.getByText('You cancelled the Google sign-in.', { exact: true }))
    const viewed = await received('pro_page_viewed')
    const selected = await received('pro_plan_selected')
    const started = await received('sign_in_started')
    assert.isFalse(viewed.signed_in)
    assert.equal(selected.plan, 'annual')
    assert.include(started, { intent: 'signup', plan: 'annual', surface: 'auth' })
  })

  test('reports the draft limit and the upgrade offer when a free save fails', async ({
    visit,
    browserContext,
    route,
    assert,
  }) => {
    const { events, received } = await captureBrowserAnalytics(browserContext)
    const user = await UserFactory.create()
    await seedDraftZinesForUser(user, FREE_MAX_ZINES_PER_USER)
    await browserContext.loginAs(user)
    const page = await visit(route('localized.editor', { locale: 'en' }))
    await page.getByRole('button', { name: 'Text', exact: true }).click()
    await page.getByTestId('editor-cloud-save-btn').click()
    await page.assertVisible(page.getByRole('link', { name: 'Upgrade to Pro', exact: true }))
    const upgradePromptViewed = await received('upgrade_prompt_viewed')
    assert.equal(upgradePromptViewed.quota, 'drafts')
    const quotaReached = await received('quota_reached')
    assert.isTrue(quotaReached.can_upgrade)
    const cloudSaveFailed = await received('zine_cloud_save_failed')
    assert.equal(cloudSaveFailed.reason, 'quota')
    assert.isFalse(events.some(({ event }) => event === 'zine_cloud_save_succeeded'))
  })
})
