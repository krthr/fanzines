import { test } from '@japa/runner'

test('exposes the full title after a keyboard rename and reload', async ({ visit, route }) => {
  const page = await visit(route('editor'))
  await page.setViewportSize({ width: 1440, height: 900 })
  const title = page.getByRole('textbox', { name: 'Título del fanzine', exact: true })
  await page.assertVisible(title.and(page.getByTitle('Fanzine sin título', { exact: true })))
  await page.getByRole('link', { name: 'Fanzines inicio', exact: true }).press('Tab')
  const name = 'Un fanzine sobre hacer fanzines '.repeat(6).trim()
  await page.keyboard.insertText(name)
  await page.keyboard.press('Tab')
  await page.assertVisible(title.and(page.getByTitle(name, { exact: true })))
  await page.assertText(page.getByTestId('local-save-status'), 'Guardado en este navegador')
  await page.reload()
  await page.assertInputValue(title, name)
  await page.assertVisible(title.and(page.getByTitle(name, { exact: true })))
})

test('keeps the title editable across the desktop and phone menu transition', async ({
  visit,
  route,
}) => {
  const page = await visit(route('localized.editor', { locale: 'en' }))
  await page.setViewportSize({ width: 1024, height: 768 })
  const title = page.getByRole('textbox', { name: 'Fanzine title', exact: true })
  await title.fill('First edition')
  await page.setViewportSize({ width: 1023, height: 768 })
  await page.assertNotExists(title)
  await page.setViewportSize({ width: 390, height: 844 })
  await page.getByRole('button', { name: 'More options', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Rename fanzine First edition', exact: true }).click()
  await title.fill('Second edition')
  await page.getByRole('button', { name: 'Save name', exact: true }).click()
  await page.setViewportSize({ width: 1920, height: 1080 })
  await page.assertInputValue(title, 'Second edition')
  await page.assertVisible(title.and(page.getByTitle('Second edition', { exact: true })))
})
