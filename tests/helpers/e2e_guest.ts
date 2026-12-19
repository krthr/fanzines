import assert from 'node:assert/strict'
import { join } from 'node:path'
import type { Browser } from 'playwright'
import { inspectFanzineArchive } from './fanzine_inspect.ts'
import { addPhoto, backup, button, freshPage, visible } from './e2e_editor.ts'
import { profiles } from './e2e_profiles.ts'

// flow-allow testing.md: native touch and viewport changes need Playwright outside the e2e web engine.
export async function rotate(browser: Browser, url: string) {
  await using page = await freshPage(browser, url, true)
  await page.goto(url + '/en/editor')
  await button(page, '+ Text').tap()
  const text = page.getByLabel('Edit the zine text', { exact: true })
  await text.fill('Coast')
  await page.setViewportSize(profiles.landscape)
  await text.press('End')
  await page.keyboard.type(' road')
  await page.setViewportSize(profiles.phone)
  await text.waitFor()
  assert.equal(await text.inputValue(), 'Coast road')
  await visible(page, 'Saved in this browser')
  await page.reload()
  await button(page, 'Save').tap()
  const [file] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('menuitem', { name: 'Download .fanzine', exact: true }).tap(),
  ])
  assert.equal(
    inspectFanzineArchive(await file.path()).document.pages[0].elements[0].text,
    'Coast road'
  )
}

// flow-allow testing.md: move an actual download between independent Playwright contexts outside Japa.
export async function portableDraft(browser: Browser, url: string, output: string) {
  await using page = await freshPage(browser, url)
  await page.goto(url + '/en')
  await button(page, '02 Fold').click()
  await visible(page, 'Lengthwise first, then into quarters.')
  await page.getByRole('link', { name: 'Make my zine', exact: true }).first().click()
  await button(page, 'Start blank').click()
  await page.getByLabel('Fanzine title', { exact: true }).fill('Low tide')
  await page.getByRole('tab', { name: 'Layouts', exact: true }).click()
  await button(page, 'Add Manifesto cover to the front cover').click()
  await button(page, 'Page 1').click()
  await page
    .getByRole('toolbar', { name: 'Add elements', exact: true })
    .getByRole('button', { name: 'Text', exact: true })
    .click()
  await page.getByLabel('Edit the zine text', { exact: true }).fill('Rock pools')
  await button(page, 'Page 2').click()
  await addPhoto(page)
  await button(page, 'Page 3').click()
  await button(page, 'Shape').click()
  await page.getByRole('menuitem', { name: 'Circle', exact: true }).click()
  await visible(page, '4 of 8 pages')
  await page.getByRole('main').getByRole('button', { name: 'Undo', exact: true }).click()
  await visible(page, '3 of 8 pages')
  await button(page, 'Redo').click()
  await visible(page, '4 of 8 pages')
  await visible(page, 'Saved in this browser')
  await page.reload()
  await visible(page, '4 of 8 pages')
  const { file, archive } = await backup(page)
  const { pages } = archive.document
  assert.ok(pages[0].elements.length)
  assert.equal(pages[1].elements[0].text, 'Rock pools')
  assert.equal(pages[2].elements[0].type, 'image')
  assert.equal(archive.assetPaths.length, 1)
  assert.equal(pages[3].elements[0].type, 'circle')
  const path = join(output, 'tide.fanzine')
  await file.saveAs(path)
  await using other = await freshPage(browser, url)
  await other.goto(url + '/en/editor')
  const [picker] = await Promise.all([
    other.waitForEvent('filechooser'),
    button(other, 'Open .fanzine').click(),
  ])
  await picker.setFiles(path)
  await visible(other, '4 of 8 pages')
  const title = other.getByLabel('Fanzine title', { exact: true })
  assert.equal(await title.inputValue(), 'Low tide')
  await title.fill('High tide')
  const { archive: edited } = await backup(other)
  assert.equal(edited.manifest.title, 'High tide')
  assert.deepEqual(edited.assetPaths, archive.assetPaths)
  assert.deepEqual(edited.document.pages, pages)
}
