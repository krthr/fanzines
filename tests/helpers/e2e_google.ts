import assert from 'node:assert/strict'
import { once } from 'node:events'
import { join } from 'node:path'
import { createServer, serve } from '@emulators/core'
import { googlePlugin, seedFromConfig } from '@emulators/google'
import type { Browser, BrowserContext, Page } from 'playwright'

const personas = ['free', 'pro', 'quota', 'admin'] as const

export async function startGoogle(url: string) {
  const { app, store } = createServer(googlePlugin)
  seedFromConfig(store, url, {
    strict_scopes: true,
    users: [...personas, 'unverified'].map((name) => ({
      name,
      email: `${name}@example.test`,
      email_verified: name !== 'unverified',
    })),
    oauth_clients: [
      {
        client_id: 'test-google-client-id',
        client_secret: 'test-google-client-secret',
        redirect_uris: [`${url}/oauth/google/callback`],
      },
    ],
  })
  const server = serve({ fetch: app.fetch, hostname: '127.0.0.1', port: 0 })
  await once(server, 'listening')
  return server
}

export class GoogleSessions {
  #states = new Map<string, Awaited<ReturnType<BrowserContext['storageState']>>>()
  #url: string
  #google: string

  constructor(url: string, port: number) {
    this.#url = url
    this.#google = `http://127.0.0.1:${port}`
  }

  async #dashboard(page: Page, name: string) {
    await page.waitForURL(this.#url + '/en/zines')
    await page.getByRole('heading', { name: 'My fanzines', exact: true }).waitFor()
    // flow-allow testing.md: the dashboard hides the email, so check the Inertia response to catch a session restored for the wrong user.
    const payload = await page.locator('script[data-page="app"]').textContent()
    assert.ok(payload)
    assert.equal(JSON.parse(payload).props.user.email, `${name}@example.test`)
  }

  async signUp(browser: Browser) {
    for (const name of [...personas, 'unverified', 'expired']) {
      await using context = await browser.newContext({ serviceWorkers: 'block' })
      await context.route('**/*', (route) =>
        [this.#url, this.#google].includes(new URL(route.request().url()).origin)
          ? route.continue()
          : route.abort()
      )
      const page = await context.newPage()
      // flow-allow testing.md: this standalone Playwright flow must obtain real cookies through Ally.
      await page.goto(this.#url + '/en/zines')
      await page.getByRole('button', { name: 'Continue with Google', exact: true }).click()
      await page.waitForURL(this.#google + '/o/oauth2/v2/auth?**')
      const auth = new URL(page.url())
      assert.equal(auth.searchParams.get('redirect_uri'), this.#url + '/oauth/google/callback')
      const state = auth.searchParams.get('state')
      assert.ok(state)
      if (name === 'expired') await context.clearCookies({ name: 'google_oauth_state' })
      const email = (name === 'expired' ? 'free' : name) + '@example.test'
      const [callback] = await Promise.all([
        page.waitForRequest(this.#url + '/oauth/google/callback?**'),
        page.getByText(email, { exact: true }).first().click(),
      ])
      const params = new URL(callback.url()).searchParams
      assert.ok(params.get('code'))
      assert.equal(params.get('state'), state)
      if (name === 'expired' || name === 'unverified') {
        await page.waitForURL(this.#url + '/en/login')
        const message =
          name === 'expired'
            ? 'Your sign-in session expired. Please try again.'
            : 'Your Google account must have a verified email address.'
        await page.getByText(message, { exact: true }).waitFor()
        const denied = await page.request.get(this.#url + '/en/zines', { maxRedirects: 0 })
        assert.equal(denied.status(), 302)
        console.log('OAuth rejected', name)
        continue
      }
      await this.#dashboard(page, name)
      this.#states.set(name, await context.storageState())
      console.log('OAuth callback passed', name)
    }
  }

  async open(browser: Browser, name: (typeof personas)[number]) {
    const storageState = this.#states.get(name)
    assert.ok(storageState, 'Run signUp before opening a persona')
    const page = await browser.newPage({ storageState, serviceWorkers: 'block' })
    await page.route('**/*', (route) =>
      new URL(route.request().url()).origin === this.#url ? route.continue() : route.abort()
    )
    // flow-allow testing.md: replay the session in a new browser context outside Japa.
    await page.goto(this.#url + '/en/zines')
    await this.#dashboard(page, name)
    return page
  }

  async verify(browser: Browser, output: string) {
    for (const name of personas) {
      await using page = await this.open(browser, name)
      const plan = page.getByRole('complementary', { name: 'Plan and billing', exact: true })
      await plan.getByText(name === 'pro' ? 'Pro Lifetime' : 'Free', { exact: true }).waitFor()
      if (name === 'quota') {
        await page
          .getByRole('meter', { name: 'Fanzines', exact: true })
          .getByText('Limit reached', { exact: true })
          .waitFor()
      }
      if (name === 'admin') {
        await page.getByRole('button', { name: 'Account', exact: true }).click()
        await page.getByRole('menuitem', { name: 'Admin', exact: true }).click()
        await page.waitForURL(this.#url + '/admin/fanzines')
        await page.getByText('Seeded Zine #1', { exact: true }).waitFor()
      }
      await page.screenshot({ path: join(output, name + '.png') })
      console.log('Restored persona passed', name)
    }
  }
}
