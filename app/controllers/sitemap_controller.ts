import type { HttpContext } from '@adonisjs/core/http'

const SITE_URL = 'https://fanzines.app'

const SITEMAP_ENTRIES = [
  { path: '/', es: '/', en: '/en' },
  { path: '/editor', es: '/editor', en: '/en/editor' },
  { path: '/en', es: '/', en: '/en' },
  { path: '/en/editor', es: '/editor', en: '/en/editor' },
] as const

export default class SitemapController {
  handle({ response }: HttpContext) {
    const urls = SITEMAP_ENTRIES.map(
      (entry) => `  <url>
    <loc>${SITE_URL}${entry.path}</loc>
    <xhtml:link rel="alternate" hreflang="es-CO" href="${SITE_URL}${entry.es}" />
    <xhtml:link rel="alternate" hreflang="en-US" href="${SITE_URL}${entry.en}" />
    <xhtml:link rel="alternate" hreflang="x-default" href="${SITE_URL}${entry.es}" />
  </url>`
    ).join('\n')

    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">
${urls}
</urlset>`

    response.header('Content-Type', 'application/xml; charset=utf-8')
    return xml
  }
}
