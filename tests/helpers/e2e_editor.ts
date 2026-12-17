import assert from 'node:assert/strict'
import type { Browser, Page } from 'playwright'
import { profiles } from './e2e_profiles.ts'
import { inspectFanzineArchive } from './fanzine_inspect.ts'

export const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
export const visible = (page: Page, text: string) => page.getByText(text, { exact: true }).waitFor()

// flow-allow testing.md: standalone Playwright needs isolated contexts for downloads, touch and Emulate redirects outside Japa.
export async function freshPage(browser: Browser, url: string, touch = false, google?: string) {
  const page = await browser.newPage({
    viewport: touch ? profiles.phone : profiles.desktop,
    hasTouch: touch,
    isMobile: touch && browser.browserType().name() !== 'firefox',
    serviceWorkers: 'block',
  })
  await page
    .context()
    .route('**/*', (route) =>
      [url, google].includes(new URL(route.request().url()).origin)
        ? route.continue()
        : route.abort()
    )
  return page
}

export async function addPhoto(page: Page) {
  const [picker] = await Promise.all([
    page.waitForEvent('filechooser'),
    button(page, 'Image').click(),
  ])
  await picker.setFiles('tests/fixtures/blue-600x300.png')
  await visible(page, 'blue-600x300.png')
}

export async function backup(page: Page) {
  await button(page, 'File').click()
  const [file] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('menuitem', { name: 'Save .fanzine', exact: true }).click(),
  ])
  const archive = inspectFanzineArchive(await file.path())
  assert.ok(archive.allHashesValid && archive.allCrcsValid)
  return { file, archive }
}
