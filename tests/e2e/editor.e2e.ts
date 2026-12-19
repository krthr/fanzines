import { test } from '@e2e-dev/web'
import { expect } from 'e2e'
import { editor, prefix, saved } from '../helpers/e2e_locale.ts'

const shape = new RegExp('^(?:\\+ )?' + editor.topbar.addShape + '$')

// flow-allow testing.md: e2e runs outside Japa to exercise its browser engines and agent.
test.beforeEach(async ({ app, browser, screen }) => {
  await browser.route('**/*', (route) =>
    new URL(route.request.url).origin === process.env.FANZINES_URL
      ? route.continue()
      : route.abort()
  )
  await app.open(prefix + '/editor')
  await expect(screen.getByRole('button', { name: shape })).toBeVisible()
})

// flow-allow flow-design-tests: verify insertion and undo together so each target proves the same edit is reversible in one session.
test('inserts a shape and undoes the edit', async ({ app, screen }) => {
  const mobile = await screen
    .getByRole('button', { name: '+ ' + editor.topbar.addShape, exact: true })
    .isVisible()
  const savedDraft = screen.getByText(saved, { exact: true })
  const undo = screen.getByRole('button', { name: editor.topbar.undo, exact: true })
  await screen.getByRole('button', { name: shape }).click()
  await screen.getByRole('menuitem', { name: editor.shapes.circle, exact: true }).click()
  if (mobile) await expect(savedDraft).toBeVisible()
  else
    await expect(
      screen.getByText(editor.topbar.progress.replace('{filled}', '1').replace('{total}', '8'), {
        exact: true,
      })
    ).toBeVisible()
  await app.screenshot('circle')
  await undo.click()
  if (mobile) await expect(savedDraft).toBeHidden()
  else
    await expect(
      screen.getByText(editor.topbar.progress.replace('{filled}', '0').replace('{total}', '8'), {
        exact: true,
      })
    ).toBeVisible()
})

test('ChatGPT edits the canvas', async ({ agent, app, screen }) => {
  const result = await agent.act(
    'Add one circle to the blank front cover using the Shape menu. Stop with the circle selected.',
    { maxModelCalls: 6 }
  )
  if (!result.modelCalls || !result.actions || result.cache)
    throw new Error('Expected live agent actions')
  console.log(`ChatGPT: ${result.modelCalls} model calls, ${result.actions} actions`)
  await expect(
    screen.getByText(editor.topbar.progress.replace('{filled}', '1').replace('{total}', '8'), {
      exact: true,
    })
  ).toBeVisible()
  await app.screenshot('agent-circle')
  await agent.assert('A circle is visible on the front cover of the zine in the canvas', {
    vision: true,
  })
})

test('keeps a starter after a reload', async ({ browser, screen }) => {
  await screen.getByRole('button', { name: 'Use a template', exact: true }).click()
  await screen.getByRole('button', { name: 'Start with Mini-comic', exact: true }).click()
  await expect(screen.getByText('Saved in this browser', { exact: true })).toBeVisible()
  const stop = await browser.onDialog((dialog) => {
    expect(dialog.type).toBe('beforeunload')
    return dialog.accept()
  })
  await browser.reload()
  await stop()
  await expect(screen.getByText('8 of 8 pages', { exact: true })).toBeVisible()
  const texture = screen.getByRole('radiogroup', { name: 'Page paper texture', exact: true })
  await expect(texture.getByRole('radio', { name: 'Newsprint', exact: true })).toBeChecked()
})
