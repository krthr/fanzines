import { test } from '@e2e-dev/web'
import { expect } from 'e2e'

// flow-allow testing.md: e2e runs outside Japa to exercise its browser engines and agent.
test.beforeEach(async ({ app, browser, screen }) => {
  await browser.route('**/*', (route) =>
    new URL(route.request.url).origin === process.env.FANZINES_URL
      ? route.continue()
      : route.abort()
  )
  await app.open('/en/editor')
  await expect(screen.getByRole('button', { name: /^(?:\+ )?Shape$/ })).toBeVisible()
})

test('inserts a shape and undoes the edit', async ({ app, screen }) => {
  const undo = screen.getByRole('button', { name: 'Undo', exact: true })
  await screen.getByRole('button', { name: /^(?:\+ )?Shape$/ }).click()
  await screen.getByRole('menuitem', { name: 'Circle', exact: true }).click()
  await expect(undo).toBeEnabled()
  await app.screenshot('circle')
  await undo.click()
  await expect(undo).toBeDisabled()
})

test('ChatGPT edits the canvas', async ({ agent, app, screen }) => {
  const result = await agent.act(
    'Add one circle to the blank first page using the Shape menu. Stop with the circle selected.',
    { maxModelCalls: 6 }
  )
  if (!result.modelCalls || !result.actions || result.cache)
    throw new Error('Expected live agent actions')
  console.log(`ChatGPT: ${result.modelCalls} model calls, ${result.actions} actions`)
  await expect(screen.getByText('1 of 8 pages', { exact: true })).toBeVisible()
  await app.screenshot('agent-circle')
  await agent.assert('A circle is visible on the first page of the canvas', { vision: true })
})
