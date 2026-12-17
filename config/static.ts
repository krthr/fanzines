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
    '/icons',
    '/favicon.ico',
    '/favicon.svg',
    '/apple-touch-icon.png',
    '/manifest.webmanifest',
    '/sw.js',
    '/offline.html',
    '/robots.txt',
    '/sitemap.xml',
    '/llms.txt',
    '/preview-revision.txt',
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
    if (filePath.endsWith('preview-revision.txt')) return { 'Cache-Control': 'no-store' }
    if (filePath.includes('/assets/') || filePath.includes('\\assets\\')) {
      return { 'Cache-Control': 'public, max-age=31536000, immutable' }
    }
    if (filePath.endsWith('/sw.js') || filePath.endsWith('\\sw.js')) {
      return {
        'Cache-Control': 'no-cache, must-revalidate',
        'Service-Worker-Allowed': '/',
      }
    }
    if (filePath.endsWith('/manifest.webmanifest') || filePath.endsWith('\\manifest.webmanifest')) {
      return {
        'Content-Type': 'application/manifest+json; charset=utf-8',
        'Cache-Control': 'public, max-age=3600',
      }
    }
    if (filePath.endsWith('/offline.html') || filePath.endsWith('\\offline.html')) {
      return { 'Cache-Control': 'no-cache' }
    }
    if (
      filePath.includes('/images/') ||
      filePath.includes('\\images\\') ||
      filePath.includes('/icons/') ||
      filePath.includes('\\icons\\') ||
      filePath.endsWith('/apple-touch-icon.png') ||
      filePath.endsWith('\\apple-touch-icon.png')
    ) {
      return { 'Cache-Control': 'public, max-age=2592000' }
    }
    return {}
  },
})

export default staticServerConfig
