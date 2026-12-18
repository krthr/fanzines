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
