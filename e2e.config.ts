import type { E2EConfig } from 'e2e'
import { chatgpt } from 'e2e/oauth/chatgpt'
import { web } from '@e2e-dev/web'
import { browsers, profiles } from './tests/helpers/e2e_profiles.ts'

const url = process.env.FANZINES_URL
if (!url || !/^http:\/\/127\.0\.0\.1:\d+$/.test(url)) {
  throw new Error('Use npm run e2e to start an isolated app')
}

export default {
  targets: browsers.flatMap((browser) =>
    Object.entries(profiles).map(([name, viewport]) => ({
      name: `${browser}-${name}`,
      engine: web({ browser, viewport }),
      app: { url, environment: 'test' as const },
    }))
  ),
  agents: { default: { model: chatgpt('gpt-6-luna') } },
  cache: 'off',
  workers: 2,
  retries: 0,
  assertionTimeout: 15000,
  trace: 'on',
  video: 'on',
  reporters: ['list', 'markdown'],
  output: process.env.FANZINES_OUTPUT,
} satisfies E2EConfig
