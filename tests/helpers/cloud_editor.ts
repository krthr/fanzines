import type { Page } from 'playwright'
import { getActiveTest } from '@japa/runner'
import { createMinimalFanzineArchiveBytes } from '#tests/helpers/fanzine_inspect'
import type { TestContext } from '@japa/runner/core'
import { UserFactory } from '#database/factories/user_factory'
import { createDraftZineForUser } from '#tests/helpers/zine_fixtures'

export async function openSavedDraft({ browserContext, visit, route }: TestContext) {
  const author = await UserFactory.create()
  const draft = await createDraftZineForUser(author, 'Saved draft')
  await browserContext.loginAs(author)
  const page = await visit(route('localized.zines.index', { locale: 'en' }))
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.getByRole('heading', { name: draft.title, exact: true }).getByRole('link').click()
  const status = page.getByTestId('cloud-save-status')
  await page.assertText(status, 'Saved')
  return {
    page,
    id: draft.id,
    status,
    title: page.getByTestId('editor-title-input'),
    editorPath: route('localized.zines.edit', { locale: 'en', id: draft.id }),
  }
}

export async function openFailedDraft(ctx: TestContext) {
  const editor = await openSavedDraft(ctx)
  const { page, title, status } = editor
  await page.route('**/zines/*', (request) => request.abort('connectionfailed'), { times: 1 })
  await title.fill('Keep this title')
  await title.press('Control+s')
  await page.assertText(status, 'Save failed')
  return editor
}

export async function loseNextCreationResponse(page: Page) {
  const { assert } = getActiveTest()!.context
  await page.route(
    '**/zines',
    async (request) => {
      const response = await request.fetch()
      await request.abort('connectionfailed')
      assert.equal(response.status(), 200, 'The server must accept the first save')
    },
    { times: 1 }
  )
}

export async function openFileOverBrowserDraft(page: Page) {
  const title = page.getByLabel('Fanzine title', { exact: true })
  await title.fill('First project')
  await page.assertText(page.getByTestId('local-save-status'), 'Saved in this browser')
  await page.getByTestId('fanzine-file-input').setInputFiles({
    name: 'other.fanzine',
    mimeType: 'application/vnd.fanzines+zip',
    buffer: Buffer.from(
      createMinimalFanzineArchiveBytes({ title: 'From file', coverText: 'Other pages' })
    ),
  })
  await page.getByRole('button', { name: 'Open in this tab', exact: true }).click()
  await page.assertInputValue(title, 'From file')
}

// Send the real PATCH through middleware and persistence, then lose only the response.
export async function dropCommittedUpdateResponse(page: Page) {
  await page.route(
    '**/zines/*',
    async (request) => {
      if (request.request().method() !== 'PATCH') return request.continue()
      const result = await request.fetch()
      if (!result.ok()) return request.fulfill({ response: result })
      await request.abort('connectionclosed')
    },
    { times: 1 }
  )
}
