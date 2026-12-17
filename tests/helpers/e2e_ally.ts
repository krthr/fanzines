import { defineConfig, services } from '@adonisjs/ally'
import env from '#start/env'

// Only copied into the disposable app's config directory by scripts/e2e.ts.
// No deployed config, provider or controller reads the emulator port.
const port = Number(process.env.EMULATE_PORT)
const url = env.get('APP_URL')
if (
  env.get('NODE_ENV') !== 'test' ||
  env.get('APP_ENV') !== 'test' ||
  env.get('HOST') !== '127.0.0.1' ||
  url !== `http://127.0.0.1:${env.get('PORT')}` ||
  env.get('DRIVE_DISK') !== 'fs' ||
  env.get('SESSION_DRIVER') !== 'memory' ||
  !Number.isInteger(port) ||
  port < 1 ||
  port > 65535
) {
  throw new Error('Emulate requires an isolated, loopback-only test server')
}
const google = `http://127.0.0.1:${port}`
export default defineConfig({
  google: services.google({
    clientId: 'test-google-client-id',
    clientSecret: 'test-google-client-secret',
    callbackUrl: `${url}/oauth/google/callback`,
    authorizeUrl: `${google}/o/oauth2/v2/auth`,
    accessTokenUrl: `${google}/oauth2/token`,
    userInfoUrl: `${google}/oauth2/v2/userinfo`,
  }),
})
