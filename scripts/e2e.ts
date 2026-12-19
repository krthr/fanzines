import { fork, type ChildProcess } from 'node:child_process'
import { once } from 'node:events'
import { cpSync, mkdtempSync, symlinkSync, mkdirSync, writeFileSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import string from '@adonisjs/core/helpers/string'
import { chromium, firefox, webkit, type Browser, type BrowserType } from 'playwright'
import { startGoogle, GoogleSessions } from '../tests/helpers/e2e_google.ts'
import { browsers, profiles } from '../tests/helpers/e2e_profiles.ts'
import { portableDraft, rotate } from '../tests/helpers/e2e_guest.ts'
import { continueDraft, freeLimit, manageProCopy } from '../tests/helpers/e2e_creator.ts'
import { publish } from '../tests/helpers/e2e_publishing.ts'
import { exportArtwork } from '../tests/helpers/e2e_exports.ts'
import { previewOrigin } from '../tests/helpers/e2e_plan.ts'
import { verifyPreview } from '../tests/helpers/e2e_preview.ts'
import { missions } from '../tests/helpers/e2e_missions.ts'

const journeys = {
  publishing: ['publish', 'exports'],
  creator: ['cloud', 'limits', 'dashboard'],
  guest: ['backup', 'rotation', 'template'],
}
const suites = new Map(
  Object.entries({
    ...journeys,
    critical: ['oauth', 'cloud', 'publish', 'exports', 'backup', 'template', 'editor'],
    nightly: ['oauth', 'touch', 'matrix', ...Object.values(journeys).flat()],
    journeys: Object.values(journeys).flat(),
    explore: missions.map((mission) => mission.name),
    all: ['oauth', 'touch', 'matrix', 'agent'],
  })
)
const mode = process.argv[2] ?? 'all'
const selected = suites.get(mode) ?? [mode]
if (!suites.has(mode) && ![...suites.values()].flat().includes(mode))
  throw new Error('Unknown suite or journey: ' + mode)
const host = '127.0.0.1'
const root = mkdtempSync(join(tmpdir(), 'fanzines-'))
const ci = process.env.FANZINES_CI === '1'
const output = resolve('.e2e', ci ? 'ci' : string.uuid())
const preview = process.env.FANZINES_PREVIEW
const targetEngine = process.env.FANZINES_ENGINE || 'chromium'
const key =
  ci && selected.some((name) => missions.some((mission) => mission.name === name))
    ? join(root, 'provider-key')
    : undefined
const local = { PATH: process.env.PATH, HOME: process.env.HOME, E2E_TELEMETRY_DISABLED: '1' }
// On macOS Firefox also initializes a profile under Application Support.
const browserEnv = { ...local, ...(process.platform === 'darwin' && { CFFIXED_USER_HOME: root }) }

class Processes {
  #browser?: Browser
  #children = new Set<ChildProcess>()
  #stopping = false

  stop = () => {
    if (this.#stopping) return
    this.#stopping = true
    void this.#browser?.close().catch((error) => {
      console.error('Failed to close the test browser', error)
    })
    for (const child of this.#children) child.kill('SIGTERM')
  }

  async launch(engine: BrowserType) {
    if (this.#stopping) throw new Error('Run interrupted')
    // Playwright's own SIGINT handler can exit before the app and SQLite cleanup.
    console.log('Stage launch')
    const browser = await engine.launch({
      env: browserEnv,
      handleSIGINT: false,
      handleSIGTERM: false,
    })
    if (this.#stopping) {
      await browser.close()
      throw new Error('Run interrupted')
    }
    this.#browser = browser
    return browser
  }

  start(file: string, args: string[], env: NodeJS.ProcessEnv, cwd = root) {
    if (this.#stopping) throw new Error('Run interrupted')
    const child = fork(file, args, {
      cwd,
      env,
      execArgv: file.endsWith('.ts') ? ['--import', '@poppinss/ts-exec'] : [],
    })
    this.#children.add(child)
    child.once('exit', () => this.#children.delete(child))
    return child
  }

  async check(child: ChildProcess) {
    const [code, signal] = await once(child, 'exit')
    if (code !== 0) {
      throw new Error(`${child.spawnargs.slice(1).join(' ')} exited with ${signal ?? code}`)
    }
  }

  async close() {
    this.stop()
    await Promise.all([...this.#children].map((child) => once(child, 'exit')))
  }

  async runLocal() {
    // Pre-create these so macOS doesn't attach deny-delete ACLs to them.
    if (process.platform === 'darwin') {
      for (const dir of [
        'Library/Application Support',
        'Library/Caches',
        'Library/Preferences',
        'Downloads',
      ]) {
        mkdirSync(join(root, dir), { recursive: true })
      }
    }
    // Copy only app inputs. No dotenv files, developer DB, shared build or HMR server.
    for (const path of [
      '.adonisjs',
      'app',
      'bin',
      'commands',
      'config',
      'database',
      'inertia',
      'providers',
      'public',
      'resources',
      'shared',
      'start',
      'types',
      'ace.js',
      'adonisrc.ts',
      'otel.ts',
      'package.json',
      'tsconfig.json',
      'vite.config.ts',
      'scripts/offline_editor.ts',
    ]) {
      cpSync(path, join(root, path), { recursive: true, filter: (src) => src !== 'public/assets' })
    }
    symlinkSync(resolve('node_modules'), join(root, 'node_modules'), 'junction')
    await using port = createServer().listen(0, host)
    await once(port, 'listening')
    const address = port.address()
    if (!address || typeof address === 'string') throw new Error('Missing local port')
    const url = `http://${host}:${address.port}`
    await using google = await startGoogle(url)
    const emulator = google.address()
    if (!emulator || typeof emulator === 'string') throw new Error('Missing emulator port')
    cpSync('tests/helpers/e2e_ally.ts', join(root, 'config/ally.ts'))
    const env = {
      EMULATE_PORT: String(emulator.port),
      ...local,
      NODE_ENV: 'test',
      APP_ENV: 'test',
      HOST: host,
      PORT: String(address.port),
      APP_URL: url,
      APP_KEY: string.random(32),
      LOG_LEVEL: 'warn',
      SESSION_DRIVER: 'memory',
      DB_DATABASE: join(root, 'test.sqlite3'),
      DRIVE_DISK: 'fs',
      DRIVE_LOCATION: join(root, 'storage'),
      LIMITER_STORE: 'memory',
      OTEL_SDK_DISABLED: 'true',
      GOOGLE_CLIENT_ID: 'test-google-client-id',
      GOOGLE_CLIENT_SECRET: 'test-google-client-secret',
    }
    console.log('Stage migration')
    await this.check(this.start('ace.js', ['migration:run'], env))
    console.log('Stage build')
    await this.check(
      this.start('node_modules/vite/bin/vite.js', ['build', '--app', '--logLevel', 'error'], {
        ...local,
        NODE_ENV: 'production',
      })
    )
    port.close()
    console.log('Stage server')
    const server = this.start('bin/server.ts', [], env)
    const [ready] = await Promise.race([
      once(server, 'message', { signal: AbortSignal.timeout(60000) }),
      this.check(server).then(() => {
        throw new Error('Server stopped')
      }),
    ])
    if (ready?.environment !== 'web' || ready.port !== address.port)
      throw new Error('Unexpected app startup')
    console.log('App', url)
    if (
      selected.includes('oauth') ||
      selected.includes('publish') ||
      journeys.creator.some((name) => selected.includes(name))
    ) {
      const sessions = new GoogleSessions(url, emulator.port)
      await using browser = await this.launch(chromium)
      console.log('Stage oauth')
      await sessions.signUp(browser)
      console.log('Stage seed')
      cpSync('tests/helpers', join(root, 'tests/helpers'), { recursive: true })
      cpSync('tests/helpers/e2e_persona_seeder.ts', join(root, 'database/seeders/personas.ts'))
      await this.check(
        this.start('ace.js', ['db:seed', '--files=database/seeders/personas.ts'], env)
      )
      if (selected.includes('oauth')) {
        console.log('Stage restore')
        await sessions.verify(browser, output)
      }
      if (selected.includes('cloud')) {
        console.log('Stage cloud')
        await continueDraft(browser, sessions, url, 'http://127.0.0.1:' + emulator.port)
        console.log('Cloud passed')
      }
      if (selected.includes('publish')) {
        console.log('Stage publish')
        await publish(browser, sessions, url)
        console.log('Publish passed')
      }
      if (selected.includes('limits')) {
        console.log('Stage limits')
        await freeLimit(browser, sessions)
        console.log('Limits passed')
      }
      if (selected.includes('dashboard')) {
        console.log('Stage dashboard')
        await manageProCopy(browser, sessions)
        console.log('Dashboard passed')
      }
    }
    if (selected.includes('touch')) {
      for (const name of browsers) {
        await using browser = await this.launch({ chromium, firefox, webkit }[name])
        for (const device of ['phone', 'landscape', 'tablet'] as const) {
          console.log('Stage touch')
          const page = await browser.newPage({
            viewport: profiles[device],
            hasTouch: true,
            isMobile: name !== 'firefox',
            serviceWorkers: 'block',
          })
          await page.route('**/*', (route) =>
            new URL(route.request().url()).origin === url ? route.continue() : route.abort()
          )
          // flow-allow testing.md: native Playwright contexts expose touch input unavailable in e2e's web engine.
          await page.goto(url + '/en/editor')
          await page.getByRole('button', { name: /^(?:\+ )?Shape$/ }).tap()
          await page.getByRole('menuitem', { name: 'Circle', exact: true }).tap()
          await page.getByRole('button', { name: 'Save', exact: true }).tap()
          await Promise.all([
            page.waitForEvent('download'),
            page.getByRole('menuitem', { name: 'Download .fanzine', exact: true }).tap(),
          ])
          await page.getByRole('button', { name: 'Undo', exact: true }).tap()
          await page.getByRole('button', { name: 'Undo', exact: true, disabled: true }).waitFor()
          await page.getByRole('button', { name: 'Redo', exact: true, disabled: false }).waitFor()
          await page.close()
          console.log('Touch passed', name, device)
        }
      }
    }
    if (selected.includes('exports')) {
      await using browser = await this.launch(chromium)
      console.log('Stage exports')
      await exportArtwork(browser, url)
      console.log('Exports passed')
    }
    if (selected.includes('backup')) {
      await using browser = await this.launch(chromium)
      console.log('Stage backup')
      await portableDraft(browser, url, output)
      console.log('Backup passed')
    }
    if (selected.includes('rotation')) {
      for (const name of browsers) {
        await using browser = await this.launch({ chromium, firefox, webkit }[name])
        console.log('Stage rotation')
        await rotate(browser, url)
        console.log('Rotation passed', name)
      }
    }
    await this.runWeb(url)
  }

  async runWeb(url: string) {
    const runs = [
      { name: 'editor', grep: 'inserts a shape', device: 'desktop' },
      { name: 'matrix', grep: 'inserts a shape', device: null },
      { name: 'agent', grep: 'ChatGPT', device: 'desktop' },
      { name: 'template', grep: 'keeps a starter', device: 'desktop' },
      ...missions.map(({ name, device }) => ({ name, device, grep: 'Explore ' + name })),
    ]
    for (const { name: suite, grep, device } of runs) {
      if (!selected.includes(suite)) continue
      console.log('Stage', suite)
      const args = ['--grep', grep]
      if (device) args.push('--target', targetEngine + '-' + device)
      await this.check(
        this.start(
          'node_modules/e2e/dist/cli/bin.js',
          ['run', ...args],
          {
            ...browserEnv,
            XDG_CONFIG_HOME: process.env.XDG_CONFIG_HOME,
            XDG_CACHE_HOME: process.env.XDG_CACHE_HOME,
            PLAYWRIGHT_BROWSERS_PATH: process.env.PLAYWRIGHT_BROWSERS_PATH,
            FANZINES_URL: url,
            FANZINES_PREVIEW: preview,
            FANZINES_KEY_FILE: key,
            FANZINES_LOCALE: process.env.FANZINES_LOCALE,
            FANZINES_OUTPUT: join(output, suite),
          },
          process.cwd()
        )
      ).catch((error) => {
        if (mode !== 'explore') throw error
        console.error('Mission execution failed', suite)
        process.exitCode = 1
      })
    }
  }
}

const processes = new Processes()
process.on('SIGINT', processes.stop)
process.on('SIGTERM', processes.stop)

try {
  mkdirSync(output, { recursive: true, mode: 0o700 })
  console.log('Artifacts', output)
  if (key) {
    if (!process.env.E2E_OPENAI_API_KEY?.trim()) throw new Error('Missing E2E_OPENAI_API_KEY')
    writeFileSync(key, process.env.E2E_OPENAI_API_KEY, { mode: 0o600 })
  }
  if (preview) {
    if (!key || mode !== 'keyboard' || targetEngine !== 'chromium')
      throw new Error('Invalid preview mission')
    const origin = previewOrigin(preview)
    await verifyPreview(origin, process.env.FANZINES_SHA!)
    await processes.runWeb(origin)
    await verifyPreview(origin, process.env.FANZINES_SHA!)
  } else {
    await processes.runLocal()
  }
} finally {
  await processes.close()
  await rm(root, { recursive: true, force: true, maxRetries: 5 })
}
