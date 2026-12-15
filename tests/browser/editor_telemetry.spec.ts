import { test } from '@japa/runner'
import testUtils from '@adonisjs/core/services/test_utils'
import limiter from '@adonisjs/limiter/services/main'
import { captureBrowserAnalytics } from '#tests/helpers/browser_analytics'
import { addPhoto } from '#tests/helpers/mobile_design_toolbar'
import { openSavedDraft } from '#tests/helpers/cloud_editor'
import { abortLocalWrites } from '#tests/helpers/local_drafts'
import { useFakeGoogleOAuth } from '#tests/helpers/fake_google_oauth'

test.group('Editor failure diagnostics', (group) => {
  group.each.setup(() => testUtils.db().truncate())
  group.each.setup(({ context }) =>
    context.browserContext.initiateSession({ domain: process.env.HOST })
  )
  group.each.teardown(() => limiter.clear(['memory']))

  test('masks sensitive query values in browser telemetry', async ({
    browserContext,
    visit,
    route,
    assert,
  }) => {
    const { received } = await captureBrowserAnalytics(browserContext)
    await visit(
      `${route('localized.editor', { locale: 'en' })}?code=private-code&state=private-state&q=private-title`
    )
    const properties = await received('$pageview')
    assert.notInclude(JSON.stringify(properties), 'private-')
  })

  test('distinguishes a dropped autosave from a server rejection', async (ctx) => {
    const { received, events } = await captureBrowserAnalytics(ctx.browserContext)
    const { page, title, status } = await openSavedDraft(ctx)
    await page.route('**/zines/*', (request) => request.abort('connectionfailed'), { times: 1 })
    await title.fill('private artwork')
    await page.assertText(status, 'Save failed')
    const failure = await received('zine_cloud_save_failed')
    ctx.assert.include(failure, {
      mode: 'auto',
      stage: 'save_document',
      operation: 'update',
      reason: 'network',
      handoff: false,
      severity: 'error',
    })
    ctx.assert.notProperty(failure, 'http_status')
    ctx.assert.isBoolean(failure.online)
    ctx.assert.isNumber(failure.duration_ms)
    ctx.assert.isString(failure.app_version)
    const exception = await received('$exception')
    ctx.assert.equal(exception.stage, 'save_document')
    ctx.assert.notInclude(JSON.stringify(events), 'private artwork')
  })

  test('correlates an HTTP rejection without recording the response body', async (ctx) => {
    const { events, received } = await captureBrowserAnalytics(ctx.browserContext)
    const { page, title, status } = await openSavedDraft(ctx)
    const id = 'a0000000-0000-4000-8000-000000000001'
    await page.route('**/zines/*', (request) =>
      request.fulfill({
        status: 422,
        headers: { 'x-request-id': id },
        json: { code: 'E_INVALID_ZINE_PAYLOAD', message: 'private server response' },
      })
    )
    await title.fill('Rejection')
    await title.press('Control+s')
    await page.assertText(status, 'Save failed')
    ctx.assert.include(await received('zine_cloud_save_failed'), {
      stage: 'save_document',
      http_status: 422,
      request_id: id,
      error_code: 'E_INVALID_ZINE_PAYLOAD',
      severity: 'warning',
    })
    ctx.assert.notInclude(JSON.stringify(events), 'private server response')
    ctx.assert.isFalse(events.some((item) => item.event === '$exception'))
  })

  test('reports failed publication without sending the server message', async (ctx) => {
    const { received } = await captureBrowserAnalytics(ctx.browserContext)
    const { page } = await openSavedDraft(ctx)
    await page.route('**/zines/*/publication', (request) =>
      request.fulfill({ status: 503, json: { message: 'private-provider-message' } })
    )
    await page.getByTestId('editor-share-btn').click()
    await page.getByTestId('publish-zine-btn').click()
    await page.assertVisible(page.getByText('private-provider-message', { exact: true }))
    const failure = await received('zine_publication_failed')
    ctx.assert.include(failure, {
      stage: 'publication_request',
      operation: 'publish',
      http_status: 503,
    })
    ctx.assert.notInclude(
      JSON.stringify([failure, await received('$exception')]),
      'private-provider-message'
    )
  })

  test('keeps an image quota rejection out of error tracking', async (ctx) => {
    const { received, events } = await captureBrowserAnalytics(ctx.browserContext)
    const { page } = await openSavedDraft(ctx)
    await page.setViewportSize({ width: 390, height: 844 })
    await page.route('**/zine-assets', (request) =>
      request.fulfill({
        status: 422,
        json: { code: 'E_ZINE_QUOTA_EXCEEDED', quota: 'images' },
      })
    )
    await addPhoto(page, '+ Photo')
    ctx.assert.include(await received('zine_cloud_save_failed'), {
      stage: 'upload_asset',
      asset_source: 'blob',
      http_status: 422,
      reason: 'quota',
      error_code: 'E_ZINE_QUOTA_EXCEEDED',
      severity: 'info',
    })
    await received('quota_reached')
    ctx.assert.isFalse(events.some((item) => item.event === '$exception'))
    ctx.assert.notInclude(JSON.stringify(events), 'blue-600x300.png')
  })

  test('distinguishes malformed successful responses from a failed request', async (ctx) => {
    const { events, received } = await captureBrowserAnalytics(ctx.browserContext)
    const { page, title, status } = await openSavedDraft(ctx)
    await page.route('**/zines/*', (request) =>
      request.fulfill({
        status: 200,
        headers: { 'x-request-id': 'private-id' },
        body: 'private-response',
      })
    )
    await title.fill('Malformed response')
    await title.press('Control+s')
    await page.assertText(status, 'Save failed')
    ctx.assert.include(await received('zine_cloud_save_failed'), {
      stage: 'save_response',
      http_status: 200,
      error_class: 'SyntaxError',
    })
    await received('$exception')
    ctx.assert.notInclude(JSON.stringify(events), 'private-')
    ctx.assert.isFalse(events.some((item) => item.event === 'zine_cloud_save_succeeded'))
  })

  test('classifies a failed editable export without sending the asset path', async ({
    browserContext,
    visit,
    route,
    assert,
  }) => {
    const { received, events } = await captureBrowserAnalytics(browserContext)
    const page = await visit(`${route('localized.editor', { locale: 'en' })}?template=photo-zine`)
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.assertText(page.getByTestId('local-save-status'), 'Saved in this browser')
    await page.route('**/images/templates/*', (request) => request.fulfill({ status: 403 }))
    await page.getByTestId('editor-file-menu').click()
    await page.getByRole('menuitem', { name: 'Save .fanzine', exact: true }).click()
    const failure = await received('zine_file_export_failed')
    assert.include(failure, {
      stage: 'read_asset',
      asset_source: 'bundled',
      before_discard: false,
      error_code: 'INVALID_ASSET',
    })
    assert.isAbove(Number(failure.asset_count), 0)
    const exception = await received('$exception')
    assert.equal(exception.error_source, 'fanzine_file_export')
    assert.notInclude(JSON.stringify(events), '/images/templates/')
  })

  test('reports a denied local read without reporting a nonexistent sign-in handoff', async ({
    browserContext,
    visit,
    route,
    assert,
  }) => {
    const { events, received } = await captureBrowserAnalytics(browserContext)
    await browserContext.addInitScript(() => {
      Object.defineProperty(globalThis, 'indexedDB', {
        get() {
          throw new DOMException('private reason', 'SecurityError')
        },
      })
    })
    const page = await visit(route('localized.editor', { locale: 'en' }))
    await page.assertTextContains(
      page.getByTestId('local-save-status'),
      'Local storage unavailable'
    )
    assert.include(await received('zine_local_draft_failed'), {
      stage: 'read_local',
      error_class: 'SecurityError',
      status: 'unavailable',
    })
    await page.getByLabel('Fanzine title', { exact: true }).fill('private name')
    await page.getByTestId('editor-cloud-save-btn').click()
    assert.include(await received('zine_handoff_failed'), {
      stage: 'write_pending',
      intent: 'save',
      recovery: 'editor',
      error_class: 'SecurityError',
    })
    await received('$exception')
    assert.notInclude(JSON.stringify(events), 'private reason')
    assert.notInclude(JSON.stringify(events), 'private name')
  })

  test('reports a failed local write once across repeated retries', async ({
    browserContext,
    visit,
    route,
    assert,
  }) => {
    const { events, received } = await captureBrowserAnalytics(browserContext)
    await abortLocalWrites(browserContext, 'all')
    const page = await visit(route('localized.editor', { locale: 'en' }))
    await page.getByLabel('Fanzine title', { exact: true }).fill('Retry this issue')
    assert.include(await received('zine_local_draft_failed'), {
      stage: 'write_local',
      error_class: 'AbortError',
      severity: 'warning',
    })
    await page.getByRole('button', { name: 'Retry in browser', exact: true }).click()
    await page.assertText(page.getByTestId('local-save-status'), 'Couldn’t save in this browser.')
    await page.getByTestId('editor-file-menu').click()
    await page.getByRole('menuitem', { name: 'Save .fanzine', exact: true }).click()
    await received('zine_file_exported')
    assert.lengthOf(
      events.filter((item) => item.event === 'zine_local_draft_failed'),
      1
    )
  })

  test('reports a corrupt sign-in archive before clearing it', async ({
    browserContext,
    visit,
    route,
    assert,
  }) => {
    useFakeGoogleOAuth()
    const { received, events } = await captureBrowserAnalytics(browserContext)
    // Simulate corrupted storage across the redirect.
    await browserContext.addInitScript(`
      const add = IDBObjectStore.prototype.add
      IDBObjectStore.prototype.add = function (value, key) {
        if (this.transaction.db.name === 'fanzines-cloud-handoff') value.bytes = new Uint8Array([0])
        return add.call(this, value, key)
      }
    `)
    const page = await visit(route('localized.editor', { locale: 'en' }))
    await page.getByLabel('Fanzine title', { exact: true }).fill('Private draft')
    await page.assertText(page.getByTestId('local-save-status'), 'Saved in this browser')
    await page.getByTestId('editor-cloud-save-btn').click()
    assert.include(await received('zine_handoff_failed'), {
      stage: 'unpack',
      intent: 'save',
      recovery: 'guest_revision',
    })
    assert.notInclude(JSON.stringify(events), 'Private draft')
  })
})
