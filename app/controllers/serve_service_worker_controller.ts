import { readFile } from 'node:fs/promises'
import app from '@adonisjs/core/services/app'
import type { HttpContext } from '@adonisjs/core/http'

const VERSION_PLACEHOLDER = '__SW_CACHE_VERSION__'

let cachedProductionScript: string | null = null

export default class ServeServiceWorkerController {
  async handle({ response }: HttpContext) {
    let script = cachedProductionScript

    if (!script) {
      const template = await readFile(app.publicPath('sw.js'), 'utf8')
      let version = 'dev'

      try {
        const manifest = await readFile(app.publicPath('assets/.vite/manifest.json'), 'utf8')
        let hash = 2166136261
        for (let i = 0; i < manifest.length; i++) {
          hash ^= manifest.charCodeAt(i)
          hash = Math.imul(hash, 16777619)
        }
        version = `v-${(hash >>> 0).toString(16).padStart(8, '0')}`
      } catch {
        version = 'dev'
      }

      script = template.replace(VERSION_PLACEHOLDER, version)

      if (app.inProduction && version !== 'dev') {
        cachedProductionScript = script
      }
    }

    response.header('Content-Type', 'application/javascript; charset=utf-8')
    response.header('Cache-Control', 'no-cache, must-revalidate')
    response.header('Service-Worker-Allowed', '/')
    return response.send(script)
  }
}
