import assert from 'node:assert/strict'
import type { Browser } from 'playwright'
import type { GoogleSessions } from './e2e_google.ts'
import { addPhoto, backup, button, cardAction, freshPage, heading, visible } from './e2e_editor.ts'

// flow-allow flow-design-tests: keep the original and the recovered copy in the two active sessions to verify that logout revokes only the departing session.
// flow-allow testing.md: Emulate handoff and a separately authenticated browser must have distinct cookies and local storage.
export async function continueDraft(
  browser: Browser,
  sessions: GoogleSessions,
  url: string,
  google: string
) {
  await using guest = await freshPage(browser, url, false, google)
  await guest.goto(url + '/en/editor')
  const title = guest.getByLabel('Fanzine title', { exact: true })
  await button(guest, 'Start blank').click()
  await title.fill('Harbour lights')
  await addPhoto(guest)
  await button(guest, 'Save').click()
  await guest.getByRole('menuitem', { name: 'Sign in to save to cloud', exact: true }).click()
  await guest.waitForURL(google + '/o/oauth2/v2/auth?**')
  await guest.getByText('free@example.test', { exact: true }).first().click()
  await guest.waitForURL(/\/en\/zines\/\d+\/edit$/)
  const original = guest.url()
  await visible(guest, 'Saved')

  await using second = await sessions.open(browser, 'free')
  await heading(second, 'Harbour lights').getByRole('link').click()
  await second.waitForURL(original)
  await visible(second, 'Saved')
  const { archive: restored } = await backup(second)
  assert.equal(restored.assetPaths.length, 1)
  assert.equal(restored.document.pages[0].elements[0].type, 'image')

  // Lose one network request, then recover the latest edit through the UI.
  await second.route(url + '/zines/*', (route) => route.abort('connectionfailed'), { times: 1 })
  const otherTitle = second.getByLabel('Fanzine title', { exact: true })
  await otherTitle.fill('Evening')
  await visible(second, 'Save failed')
  await otherTitle.fill('Evening edition')
  await button(second, 'Retry cloud save').click()
  await visible(second, 'Saved')
  await second.reload()
  await visible(second, 'Saved')
  assert.equal(await otherTitle.inputValue(), 'Evening edition')

  await title.fill('Morning edition')
  await button(guest, 'Save my edits as a copy').click()
  await guest.waitForURL(
    (next) => next.href !== original && /\/zines\/\d+\/edit$/.test(next.pathname)
  )
  await visible(guest, 'Saved')
  await guest.reload()
  await visible(guest, 'Saved')
  const { archive: copy } = await backup(guest)
  assert.deepEqual(copy.assetPaths, restored.assetPaths)
  assert.deepEqual(copy.document.pages, restored.document.pages)
  await guest.goto(url + '/en/zines')
  await heading(guest, 'Evening edition').waitFor()
  await heading(guest, 'Morning edition').waitFor()
  await button(guest, 'Account').click()
  await guest.getByRole('menuitem', { name: 'Log out', exact: true }).click()
  await guest.getByRole('link', { name: 'Log in', exact: true }).waitFor()
  await guest.goto(original)
  await button(guest, 'Continue with Google').waitFor()
  await using stranger = await sessions.open(browser, 'pro')
  const denied = await stranger.goto(original)
  assert.equal(denied?.status(), 404)
  assert.equal(await stranger.getByLabel('Fanzine title', { exact: true }).count(), 0)
  await second.reload()
  await visible(second, 'Saved')
  assert.equal(await otherTitle.inputValue(), 'Evening edition')
}

export async function freeLimit(browser: Browser, sessions: GoogleSessions) {
  await using free = await sessions.open(browser, 'quota')
  await cardAction(free, 'Seeded Zine #1', 'Duplicate')
  await visible(free, 'You have reached the maximum of 10 saved fanzines.')
  await free.reload()
  await heading(free, 'Seeded Zine #1').waitFor()
  assert.equal(await free.getByRole('article').count(), 10)
}

export async function manageProCopy(browser: Browser, sessions: GoogleSessions) {
  await using pro = await sessions.open(browser, 'pro')
  await cardAction(pro, 'Studio #1', 'Duplicate')
  await cardAction(pro, 'Studio #1 (copy)', 'Rename')
  await pro.getByLabel('Fanzine title', { exact: true }).fill('Eleventh issue')
  await button(pro, 'Save name').click()
  await heading(pro, 'Eleventh issue').waitFor()
  await pro.reload()
  await cardAction(pro, 'Eleventh issue', 'Delete')
  await button(pro, 'Delete fanzine').click()
  await heading(pro, 'Eleventh issue').waitFor({ state: 'detached' })
  await pro.reload()
  await heading(pro, 'Studio #1').waitFor()
  assert.equal(await pro.getByRole('article').count(), 10)
}
