import { defineConfig } from '@adonisjs/static'

/**
 * Configuration options to tweak the static files middleware.
 * The complete set of options are documented on the
 * official documentation website.
 *
 * https://docs.adonisjs.com/guides/basics/static-file-server
 */
const staticServerConfig = defineConfig({
  /**
   * Enable or disable static file serving middleware.
   */
  enabled: true,

  /**
   * URL paths to look up in the "public" directory. Any other request
   * skips the filesystem and goes to your routes. Add the path of each
   * file or folder that you put in the "public" directory.
   */
  prefixes: [
    '/assets',
    '/images',
    '/favicon.ico',
    '/favicon.svg',
    '/robots.txt',
    '/sitemap.xml',
    '/llms.txt',
  ],

  /**
   * Generate ETag headers for client/proxy caching.
   */
  etag: true,

  /**
   * Include Last-Modified headers for conditional requests.
   */
  lastModified: true,

  /**
   * Policy for files starting with a dot.
   */
  dotFiles: 'ignore',

  /**
   * Default 1-day cache for root static files; longer lifetimes for hashed assets and images.
   */
  maxAge: '1d',
  headers(filePath) {
    if (filePath.includes('/assets/') || filePath.includes('\\assets\\')) {
      return { 'Cache-Control': 'public, max-age=31536000, immutable' }
    }
    if (filePath.includes('/images/') || filePath.includes('\\images\\')) {
      return { 'Cache-Control': 'public, max-age=2592000' }
    }
    return {}
  },
})

export default staticServerConfig
