import assert from 'node:assert/strict'
import type { Browser } from 'playwright'
import type { GoogleSessions } from './e2e_google.ts'
import { addPhoto, backup, button, freshPage, heading, visible } from './e2e_editor.ts'
import { profiles } from './e2e_profiles.ts'

// flow-allow testing.md: a separate anonymous touch context follows the author's actual share URL.
export async function publish(browser: Browser, sessions: GoogleSessions, url: string) {
  await using author = await sessions.open(browser, 'pro')
  await heading(author, 'Studio #2').getByRole('link').click()
  await button(author, 'Page 1').click()
  await addPhoto(author)
  await visible(author, '2 of 8 pages')
  await button(author, 'Review').click()
  await button(author, 'Share a link').click()
  await author.getByRole('switch', { name: 'Allow .fanzine download & remix', exact: true }).check()
  await button(author, 'Publish link').click()
  await button(author, 'Confirm publication').click()
  const share = author.getByLabel('Shareable fanzine link', { exact: true })
  const link = await share.inputValue()
  assert.equal(new URL(link).origin, url)

  await using reader = await freshPage(browser, url, true)
  await reader.goto(link)
  await heading(reader, 'Studio #2').waitFor()
  // The server-rendered cover appears before the phone reader installs zoom gestures.
  await button(reader, 'Reset zoom').waitFor()
  const cover = reader.getByTestId('reader-page-front-cover')
  await cover.tap()
  await cover.tap()
  await visible(reader, '200%')
  await button(reader, 'Next page').tap()
  await reader.getByTestId('reader-page-p1').waitFor()
  await visible(reader, '100%')
  await button(reader, 'Print & more').tap()
  await button(reader, 'Remix').tap()
  await reader.waitForURL(url + '/en/editor')
  await reader.setViewportSize(profiles.desktop)
  await visible(reader, '2 of 8 pages')
  await reader.getByLabel('Fanzine title', { exact: true }).fill('My remix')
  await button(author, 'Unpublish').click()
  await button(author, 'Confirm unpublish').click()
  await button(author, 'Publish link').waitFor()
  await using anonymous = await freshPage(browser, url)
  const denied = await anonymous.goto(link)
  assert.equal(denied?.status(), 404)
  const { archive } = await backup(reader)
  assert.equal(archive.manifest.title, 'My remix')
  assert.equal(archive.assetPaths.length, 1)
  assert.equal(archive.document.pages[1].elements[0].type, 'image')
}
