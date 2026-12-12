import { test } from '@japa/runner'
import drive from '@adonisjs/drive/services/main'
import testUtils from '@adonisjs/core/services/test_utils'
import { UserFactory } from '#database/factories/user_factory'
import { setupPublishedZine } from '#tests/helpers/zine_fixtures'
import { captureBrowserAnalytics } from '#tests/helpers/browser_analytics'
import { captureCreatorSurveys } from '#tests/helpers/creator_surveys'
import { seedDraftZinesForUser } from '#tests/helpers/entitlement_fixtures'
import { FREE_MAX_ZINES_PER_USER } from '#values/zine_limits'

test.group('Creator surveys', (group) => {
  group.each.setup(() => testUtils.db().truncate())
  group.each.setup(({ context }) =>
    context.browserContext.initiateSession({ domain: process.env.HOST })
  )

  test('sends only an explicit {locale} answer after three quiet minutes')
    .with([
      { locale: 'fr', question: 'Quelque chose t’empêche de commencer ?', send: 'Envoyer' },
      { locale: 'pt-br', question: 'Algo está impedindo você de começar?', send: 'Enviar' },
    ])
    .run(async ({ visit, browserContext, route, assert }, { locale, question, send }) => {
      const { events, received, loaded } = await captureCreatorSurveys(browserContext)
      const page = await visit(route('localized.editor', { locale }))
      await loaded
      await received('zine_editor_opened')
      await page.clock.fastForward(170_000)
      await page.assertNotExists(page.getByText(question, { exact: true }))
      await page.clock.fastForward(11_000)
      await page.getByText(question, { exact: true }).click()
      await page.getByRole('textbox', { name: question, exact: true }).fill('  Need help  ')
      await received('survey shown')
      assert.notInclude(JSON.stringify(events), 'Need help')
      await page.getByRole('button', { name: send, exact: true }).click()
      const sent = await received('survey sent')
      assert.include(sent, {
        locale,
        '$survey_completed': true,
        '$survey_response_test-question': 'Need help',
      })
      assert.isString(sent.$survey_submission_id)
      await page.assertNotExists(page.getByText(question, { exact: true }))
      assert.isFalse(events.some((item) => item.event === 'survey dismissed'))
      assert.isEmpty(
        await page.evaluate(() => Object.keys(localStorage).filter((key) => /survey/i.test(key)))
      )
    })

  test('keeps unsent feedback when a background notice appears', async ({
    visit,
    browserContext,
    route,
    assert,
    cleanup,
  }) => {
    cleanup(() => browserContext.setOffline(false))
    const { events, received, loaded } = await captureCreatorSurveys(browserContext)
    const page = await visit(route('localized.editor', { locale: 'en' }))
    await loaded
    await received('zine_editor_opened')
    await page.clock.fastForward(181_000)
    const question = 'Is anything stopping you from getting started?'
    await page.getByText(question, { exact: true }).click()
    const field = page.getByRole('textbox', { name: question, exact: true })
    await field.fill('I need help folding')
    await browserContext.setOffline(true)
    await page.assertVisible(page.getByText("You're offline", { exact: true }))
    await page.assertInputValue(field, 'I need help folding')
    await browserContext.setOffline(false)
    await page.getByRole('button', { name: 'Send', exact: true }).click()
    const sent = await received('survey sent')
    assert.equal(sent['$survey_response_test-question'], 'I need help folding')
    assert.isFalse(events.some((e) => e.event === 'survey dismissed'))
  })

  test('cancels the getting-started prompt after a meaningful edit outside the sample', async ({
    visit,
    browserContext,
    route,
  }) => {
    const { received, loaded } = await captureCreatorSurveys(browserContext)
    const page = await visit(route('localized.editor', { locale: 'en' }))
    await loaded
    await page.getByRole('button', { name: 'Text', exact: true }).click()
    await page.getByTestId('page-tile-p1').click()
    await received('zine_first_edit')
    await page.clock.fastForward(190_000)
    await page.assertNotExists(
      page.getByRole('complementary', { name: /getting started|using Fanzines/ })
    )
  })

  test('asks after a nonblank export and respects dismissal on later exports', async ({
    visit,
    browserContext,
    route,
    assert,
  }) => {
    const { events, received, loaded } = await captureCreatorSurveys(browserContext, {
      sample: true,
    })
    const page = await visit(route('localized.editor', { locale: 'en' }))
    await loaded
    await page.getByRole('button', { name: 'Text', exact: true }).click()
    await page.getByLabel('Edit the zine text', { exact: true }).fill('Secret cover')
    await page.getByRole('button', { name: 'Review', exact: true }).click()
    const download = page.getByRole('button', { name: 'Download A4 PDF', exact: true })
    await download.click()
    await received('zine_pdf_export_succeeded')
    const ready = page.getByRole('dialog', { name: 'Your zine is ready', exact: true })
    await page.assertVisible(ready)
    const prompt = page.getByRole('complementary', { name: /How easy/ })
    await page.clock.fastForward(60_000)
    await page.assertNotExists(prompt)
    await page.keyboard.press('Escape')
    await page.assertNotExists(ready)
    await page.clock.fastForward(3000)
    await page.assertVisible(prompt)
    await prompt.getByRole('button', { name: 'Close', exact: true }).click()
    await received('survey dismissed')
    await download.click()
    await page.assertVisible(ready)
    await page.keyboard.press('Escape')
    await page.assertNotExists(ready)
    await page.clock.fastForward(60_000)
    await page.assertNotExists(prompt)
    assert.lengthOf(
      events.filter((e) => e.event === 'survey shown'),
      1
    )
    assert.notInclude(JSON.stringify(events), 'Secret cover')
    assert.isEmpty(
      await page.evaluate(() => Object.keys(localStorage).filter((key) => /survey/i.test(key)))
    )
  })

  test('submits a numeric ease rating after exporting from the phone toolbar', async ({
    visit,
    browserContext,
    route,
    assert,
  }) => {
    const { received, loaded } = await captureCreatorSurveys(browserContext)
    const page = await visit(route('localized.editor', { locale: 'en' }))
    await page.setViewportSize({ width: 390, height: 844 })
    await loaded
    await page.getByRole('button', { name: '+ Text', exact: true }).first().click()
    await page.getByLabel('Edit the zine text', { exact: true }).fill('Cover')
    await page.getByRole('button', { name: 'Review', exact: true }).click()
    await page
      .getByTestId('editor-topbar')
      .getByRole('button', { name: 'Download A4 PDF', exact: true })
      .click()
    const ready = page.getByRole('dialog', { name: 'Your zine is ready', exact: true })
    await page.assertVisible(ready)
    await page.keyboard.press('Escape')
    await page.assertNotExists(ready)
    await page.clock.fastForward(3000)
    await page.getByText('How easy was it to create your zine?', { exact: true }).click()
    const prompt = page.getByRole('complementary', { name: /How easy/ })
    await prompt.getByRole('button', { name: '5', exact: true }).click()
    const sent = await received('survey sent')
    assert.strictEqual(sent['$survey_response_test-question'], 5)
    assert.deepEqual(sent.$survey_questions, [
      { id: 'test-question', question: 'How easy was it to create your zine?' },
    ])
    await page.assertNotExists(prompt)
  })

  test('prioritizes an upgradeable limit over the sampled use question', async ({
    visit,
    browserContext,
    route,
    assert,
  }) => {
    const { received, loaded } = await captureCreatorSurveys(browserContext, { sample: true })
    const user = await UserFactory.create()
    await seedDraftZinesForUser(user, FREE_MAX_ZINES_PER_USER)
    await browserContext.loginAs(user)
    const page = await visit(route('localized.editor', { locale: 'en' }))
    await loaded
    await page.getByRole('button', { name: 'Text', exact: true }).click()
    await page.getByTestId('editor-cloud-save-btn').click()
    await received('quota_reached')
    await page.clock.fastForward(6000)
    await page.clock.fastForward(3000)
    await page.assertVisible(
      page.getByText('What would make Pro worth paying for?', { exact: true })
    )
    const shown = await received('survey shown')
    assert.property(shown.$set, '$survey_last_seen_date')
  })

  test('prioritizes returning creators after editing another zine from a populated library', async ({
    visit,
    browserContext,
    route,
  }) => {
    const { received, loaded } = await captureCreatorSurveys(browserContext, { sample: true })
    const user = await UserFactory.create()
    await seedDraftZinesForUser(user, 1)
    await browserContext.loginAs(user)
    const page = await visit(route('localized.zines.index', { locale: 'en' }))
    await page.getByRole('link', { name: 'New fanzine', exact: true }).click()
    await loaded
    await page.getByRole('button', { name: 'Text', exact: true }).click()
    await page.getByTestId('page-tile-p1').click()
    await received('zine_first_edit')
    await page.clock.fastForward(46_000)
    await page.assertVisible(
      page.getByText('What keeps you coming back to Fanzines?', { exact: true })
    )
  })

  test('skips an untranslated returning question and offers the localized fallback', async ({
    visit,
    browserContext,
    route,
  }) => {
    const { received, loaded } = await captureCreatorSurveys(browserContext, { sample: true })
    const user = await UserFactory.create()
    await seedDraftZinesForUser(user, 1)
    await browserContext.loginAs(user)
    const page = await visit(route('zines.index'))
    await page.getByRole('link', { name: 'Nuevo fanzine', exact: true }).click()
    await loaded
    await page.getByRole('button', { name: 'Texto', exact: true }).click()
    await page.getByTestId('page-tile-p1').click()
    await received('zine_first_edit')
    await page.clock.fastForward(46_000)
    await page.assertVisible(page.getByText('¿Para qué usas Fanzines?', { exact: true }))
  })

  test('records the canonical choice for a sampled creator using Spanish', async ({
    visit,
    browserContext,
    route,
    assert,
  }) => {
    const { received, loaded } = await captureCreatorSurveys(browserContext, { sample: true })
    const page = await visit(route('editor'))
    await loaded
    await page.getByRole('button', { name: 'Texto', exact: true }).click()
    await page.getByTestId('page-tile-p1').click()
    await received('zine_first_edit')
    await page.clock.fastForward(46_000)
    await page.getByText('¿Para qué usas Fanzines?', { exact: true }).click()
    await page.getByRole('button', { name: 'Enseñanza o clases', exact: true }).click()
    const sent = await received('survey sent')
    assert.equal(sent['$survey_response_test-question'], 'Teaching/classroom')
    assert.isFalse(sent.$process_person_profile)
  })

  test('waits for publication and closing the share dialog before asking about plans', async ({
    visit,
    browserContext,
    route,
    assert,
  }) => {
    using fakeDisk = drive.fake('fs')
    void fakeDisk
    const { received, loaded } = await captureCreatorSurveys(browserContext)
    const user = await UserFactory.create()
    await seedDraftZinesForUser(user, 1)
    await browserContext.loginAs(user)
    const page = await visit(route('localized.zines.index', { locale: 'en' }))
    await page
      .getByRole('link', { name: /Seeded Zine/ })
      .first()
      .click()
    await loaded
    await page.getByTestId('editor-share-btn').click()
    const question = page.getByText('What are you planning to do with your zine?', { exact: true })
    const published = page.waitForResponse(
      (r) => r.url().endsWith('/publication') && r.request().method() === 'POST'
    )
    await page.getByTestId('publish-zine-btn').click()
    const response = await published
    assert.equal(response.status(), 200)
    await page.assertVisible(page.getByTestId('share-link-box'))
    await page.clock.fastForward(6000)
    await page.assertNotExists(question)
    await page.keyboard.press('Escape')
    await page.assertNotExists(page.getByRole('dialog'))
    await page.clock.fastForward(3000)
    await page.assertVisible(question)
    await question.click()
    await page.getByRole('textbox', { name: /planning/ }).fill('Print it')
    await page.getByRole('button', { name: 'Send', exact: true }).click()
    const sent = await received('survey sent')
    assert.property(sent.$set, `$survey_responded/${sent.$survey_id}`)
    assert.notInclude(JSON.stringify(sent), 'Seeded Zine')
  })

  test('updating a live link does not trigger a new publication question', async ({
    visit,
    browserContext,
    route,
    assert,
  }) => {
    using fakeDisk = drive.fake('fs')
    void fakeDisk
    const { events, loaded } = await captureCreatorSurveys(browserContext)
    const { author, zine } = await setupPublishedZine()
    await browserContext.loginAs(author)
    const page = await visit(route('localized.zines.edit', { locale: 'en', id: zine.id }))
    await loaded
    await page.getByTestId('editor-share-btn').click()
    await page.getByTestId('publish-zine-btn').click()
    await page.assertVisible(page.getByText('Published version updated', { exact: true }))
    await page.keyboard.press('Escape')
    await page.assertNotExists(page.getByRole('dialog'))
    await page.clock.fastForward(6000)
    await page.clock.fastForward(3000)
    await page.assertNotExists(
      page.getByText('What are you planning to do with your zine?', { exact: true })
    )
    assert.isFalse(events.some((e) => e.event === 'survey shown'))
  })

  test('a blank download does not count as the first export', async ({
    visit,
    browserContext,
    route,
    assert,
  }) => {
    const { events, received, loaded } = await captureCreatorSurveys(browserContext)
    const page = await visit(route('localized.editor', { locale: 'en' }))
    await loaded
    await page.getByRole('button', { name: 'Review', exact: true }).click()
    await page.getByRole('button', { name: 'Download A4 PDF', exact: true }).click()
    await page
      .getByRole('dialog')
      .getByRole('button', { name: 'Download A4 PDF', exact: true })
      .click()
    await received('zine_pdf_export_succeeded')
    await page.clock.fastForward(6000)
    await page.clock.fastForward(3000)
    await page.assertNotExists(
      page.getByText('How easy was it to create your zine?', { exact: true })
    )
    assert.isFalse(events.some((e) => e.event === 'survey shown'))
  })

  test('leaving the editor cancels the getting-started timer', async ({
    visit,
    browserContext,
    route,
    assert,
  }) => {
    const { events, received, loaded } = await captureCreatorSurveys(browserContext)
    const page = await visit(route('localized.editor', { locale: 'en' }))
    await loaded
    await page.getByRole('link', { name: 'Fanzines home', exact: true }).click()
    await page.assertVisible(
      page.getByRole('button', { name: 'Print this sheet', exact: true }).first()
    )
    await page.clock.fastForward(190_000)
    await received('zine_editor_opened')
    assert.isFalse(events.some((e) => e.event === 'survey shown'))
  })

  test('printing the homepage sample never requests editor feedback', async ({
    visit,
    browserContext,
    route,
    assert,
  }) => {
    const { events, received } = await captureBrowserAnalytics(browserContext, {
      surveys: [],
      flags: { eligible: true },
    })
    const requests: string[] = []
    browserContext.on('request', (request) => requests.push(request.url()))
    const page = await visit(route('localized.home', { locale: 'en' }))
    await page.getByRole('button', { name: 'Print this sheet', exact: true }).first().click()
    const sample = await received('zine_pdf_export_succeeded')
    assert.equal(sample.surface, 'home_page')
    assert.isFalse(requests.some((url) => url.includes('/ingest/api/surveys/')))
    assert.isFalse(events.some((e) => e.event === 'survey shown'))
  })

  test('loading a starter retires the blank canvas question without counting a first edit', async ({
    visit,
    browserContext,
    route,
    assert,
  }) => {
    const { events, received, loaded } = await captureCreatorSurveys(browserContext)
    const page = await visit(route('localized.editor', { locale: 'en' }))
    await loaded
    await page.getByRole('button', { name: 'Use a template', exact: true }).click()
    await page.getByRole('button', { name: 'Start with Mini-comic', exact: true }).click()
    await received('zine_template_applied')
    await page.clock.fastForward(30_000)
    await page.clock.fastForward(190_000)
    await page.assertNotExists(
      page.getByText('Is anything stopping you from getting started?', { exact: true })
    )
    assert.isFalse(events.some((e) => e.event === 'zine_first_edit'))
  })

  test('refuses to load survey definitions with another project token in tests', async ({
    visit,
    browserContext,
    route,
    assert,
  }) => {
    const { received } = await captureBrowserAnalytics(browserContext, {
      surveys: [],
      flags: { eligible: true },
      token: 'phc_other_fake_project',
    })
    const requests: string[] = []
    browserContext.on('request', (request) => requests.push(request.url()))
    await visit(route('localized.editor', { locale: 'en' }))
    await received('zine_editor_opened')
    assert.isFalse(requests.some((url) => url.includes('/ingest/api/surveys/')))
  })

  test('suppresses feedback when {reason}')
    .with([
      { reason: 'the survey was archived', archived: true },
      { reason: 'the survey is still a draft', draft: true },
      { reason: 'the targeting flag excludes the creator', eligible: false },
    ])
    .run(async ({ visit, browserContext, route, assert }, settings) => {
      const { events, received, loaded } = await captureCreatorSurveys(browserContext, settings)
      const page = await visit(route('localized.editor', { locale: 'en' }))
      await loaded
      await received('zine_editor_opened')
      await page.clock.fastForward(190_000)
      await page.assertNotExists(
        page.getByText('Is anything stopping you from getting started?', { exact: true })
      )
      assert.isFalse(events.some((e) => e.event === 'survey shown'))
    })
})
