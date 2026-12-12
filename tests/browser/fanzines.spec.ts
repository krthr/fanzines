import { readFileSync, statSync } from 'node:fs'
import { test } from '@japa/runner'
import app from '@adonisjs/core/services/app'
import {
  applyDistinctPageColors,
  DIGITAL_LANDSCAPE_WIDTH_PT,
  DIGITAL_PAGE_COLORS,
  DIGITAL_PAGE_HEIGHT_PT,
  DIGITAL_PORTRAIT_WIDTH_PT,
  inspectPdf,
} from '#tests/helpers/pdf_inspect'
import {
  getCarouselSlidePageCenters,
  inspectZipPngArchive,
  SOCIAL_CAROUSEL_BACKDROP_HEX,
} from '#tests/helpers/zip_inspect'
import { waitForAppServiceWorker } from '#tests/helpers/pwa'

test.group('Fanzines landing and locale switching', () => {
  test('hydrates pages without Vue hydration mismatches', async ({
    browserContext,
    route,
    assert,
  }) => {
    const routesToCheck = [
      route('home'),
      route('editor'),
      route('templates'),
      route('guide'),
      route('privacy'),
      route('terms'),
      route('sessions.create'),
      route('accounts.create'),
      route('localized.home', { locale: 'en' }),
      route('localized.editor', { locale: 'en' }),
      route('localized.templates', { locale: 'en' }),
      route('localized.guide', { locale: 'en' }),
      route('localized.privacy', { locale: 'en' }),
      route('localized.terms', { locale: 'en' }),
      route('localized.sessions.create', { locale: 'en' }),
      route('localized.accounts.create', { locale: 'en' }),
      route('localized.home', { locale: 'fr' }),
      route('localized.editor', { locale: 'fr' }),
      route('localized.templates', { locale: 'fr' }),
      route('localized.guide', { locale: 'fr' }),
      route('localized.privacy', { locale: 'fr' }),
      route('localized.terms', { locale: 'fr' }),
      route('localized.sessions.create', { locale: 'fr' }),
      route('localized.accounts.create', { locale: 'fr' }),
      route('localized.home', { locale: 'pt-br' }),
      route('localized.editor', { locale: 'pt-br' }),
      route('localized.templates', { locale: 'pt-br' }),
      route('localized.guide', { locale: 'pt-br' }),
      route('localized.privacy', { locale: 'pt-br' }),
      route('localized.terms', { locale: 'pt-br' }),
      route('localized.sessions.create', { locale: 'pt-br' }),
      route('localized.accounts.create', { locale: 'pt-br' }),
    ]

    const warnings: string[] = []
    for (const target of routesToCheck) {
      const page = await browserContext.newPage()
      page.on('console', (msg) => {
        const text = msg.text()
        if (text.includes('Hydration') || text.includes('[Vue warn]') || msg.type() === 'error') {
          warnings.push(`[${target}] (${msg.type()}) ${text}`)
        }
      })
      page.on('pageerror', (err) => {
        warnings.push(`[${target}] (pageerror) ${err.message}`)
      })
      await page.goto(target)
      await page.waitForLoadState('networkidle')
      await page.close()
    }

    assert.deepEqual(warnings, [])
  })

  test('renders the Spanish landing page at / and switches across supported languages', async ({
    visit,
    route,
  }) => {
    const page = await visit(route('home'))

    await page.assertPath(route('home'))
    await page.assertTitleContains('Crea tu fanzine digital online gratis en hoja A4')
    await page.assertVisible(page.getByRole('link', { name: 'Crear mi fanzine', exact: true }))

    await page.getByRole('button', { name: 'Idioma: Español', exact: true }).first().click()
    await page.getByRole('menuitem', { name: 'English', exact: true }).click()

    await page.assertPath(route('localized.home', { locale: 'en' }))
    await page.assertTitleContains('Free Online Zine Maker — 8-Page Printable A4 PDF')
    await page.assertVisible(page.getByRole('link', { name: 'Make my zine', exact: true }))

    await page.getByRole('button', { name: 'Language: English', exact: true }).first().click()
    await page.getByRole('menuitem', { name: 'Français', exact: true }).click()

    await page.assertPath(route('localized.home', { locale: 'fr' }))
    await page.assertTitleContains('Créer un fanzine en ligne gratuit (PDF A4 8 pages)')
    await page.assertVisible(page.getByRole('link', { name: 'Créer mon fanzine', exact: true }))

    await page.getByRole('button', { name: 'Langue: Français', exact: true }).first().click()
    await page.getByRole('menuitem', { name: 'Português (Brasil)', exact: true }).click()

    await page.assertPath(route('localized.home', { locale: 'pt-br' }))
    await page.assertTitleContains('Criar fanzine online grátis em folha A4 (PDF)')
    await page.assertVisible(page.getByRole('link', { name: 'Criar meu fanzine', exact: true }))
  })

  test('renders crawlable locale links in raw SSR HTML for {label}')
    .with([
      {
        label: 'Spanish home',
        path: '/',
        activeLanguage: 'es',
        expectedLinks: [
          { href: '/', language: 'es' },
          { href: '/en', language: 'en' },
          { href: '/fr', language: 'fr' },
          { href: '/pt-br', language: 'pt-BR' },
        ],
      },
      {
        label: 'English home',
        path: '/en',
        activeLanguage: 'en',
        expectedLinks: [
          { href: '/', language: 'es' },
          { href: '/en', language: 'en' },
          { href: '/fr', language: 'fr' },
          { href: '/pt-br', language: 'pt-BR' },
        ],
      },
      {
        label: 'templates',
        path: '/templates',
        activeLanguage: 'es',
        expectedLinks: [
          { href: '/templates', language: 'es' },
          { href: '/en/templates', language: 'en' },
          { href: '/fr/templates', language: 'fr' },
          { href: '/pt-br/templates', language: 'pt-BR' },
        ],
      },
      {
        label: 'guide',
        path: '/guide',
        activeLanguage: 'es',
        expectedLinks: [
          { href: '/guide', language: 'es' },
          { href: '/en/guide', language: 'en' },
          { href: '/fr/guide', language: 'fr' },
          { href: '/pt-br/guide', language: 'pt-BR' },
        ],
      },
      {
        label: 'privacy',
        path: '/privacy',
        activeLanguage: 'es',
        expectedLinks: [
          { href: '/privacy', language: 'es' },
          { href: '/en/privacy', language: 'en' },
          { href: '/fr/privacy', language: 'fr' },
          { href: '/pt-br/privacy', language: 'pt-BR' },
        ],
      },
      {
        label: 'terms',
        path: '/terms',
        activeLanguage: 'es',
        expectedLinks: [
          { href: '/terms', language: 'es' },
          { href: '/en/terms', language: 'en' },
          { href: '/fr/terms', language: 'fr' },
          { href: '/pt-br/terms', language: 'pt-BR' },
        ],
      },
    ])
    .run(async ({ browserContext, assert }, { path, activeLanguage, expectedLinks }) => {
      const response = await browserContext.request.get(path)
      assert.equal(response.status(), 200)

      const html = await response.text()
      const anchorTags = html.match(/<a\b[^>]*>/g) ?? []

      for (const expected of expectedLinks) {
        const match = anchorTags.find(
          (tag) =>
            tag.includes(`href="${expected.href}"`) &&
            tag.includes(`hreflang="${expected.language}"`) &&
            tag.includes(`lang="${expected.language}"`)
        )

        assert.exists(
          match,
          `Expected SSR <a href="${expected.href}" hreflang="${expected.language}" lang="${expected.language}"> on ${path}`
        )

        if (expected.language === activeLanguage) {
          assert.include(match!, 'aria-current="page"')
          continue
        }

        assert.notInclude(match!, 'aria-current="page"')
      }
    })

  test('renders direct inline locale links in the footer and switches language without opening a dropdown', async ({
    visit,
    route,
    assert,
  }) => {
    const page = await visit(route('home'))
    const footerLocaleNav = page.locator('footer').getByRole('navigation', {
      name: 'Idioma',
      exact: true,
    })

    const spanishLink = footerLocaleNav.getByRole('link', { name: 'Español', exact: true })
    const englishLink = footerLocaleNav.getByRole('link', { name: 'English', exact: true })
    const frenchLink = footerLocaleNav.getByRole('link', { name: 'Français', exact: true })
    const portugueseLink = footerLocaleNav.getByRole('link', {
      name: 'Português (Brasil)',
      exact: true,
    })

    await page.assertVisible(spanishLink)
    await page.assertVisible(englishLink)
    await page.assertVisible(frenchLink)
    await page.assertVisible(portugueseLink)

    assert.equal(await spanishLink.getAttribute('href'), '/')
    assert.equal(await spanishLink.getAttribute('hreflang'), 'es')
    assert.equal(await spanishLink.getAttribute('lang'), 'es')
    assert.equal(await spanishLink.getAttribute('aria-current'), 'page')

    assert.equal(await englishLink.getAttribute('href'), '/en')
    assert.equal(await englishLink.getAttribute('hreflang'), 'en')
    assert.equal(await englishLink.getAttribute('lang'), 'en')
    assert.isNull(await englishLink.getAttribute('aria-current'))

    assert.equal(await frenchLink.getAttribute('href'), '/fr')
    assert.equal(await frenchLink.getAttribute('hreflang'), 'fr')
    assert.equal(await frenchLink.getAttribute('lang'), 'fr')
    assert.isNull(await frenchLink.getAttribute('aria-current'))

    assert.equal(await portugueseLink.getAttribute('href'), '/pt-br')
    assert.equal(await portugueseLink.getAttribute('hreflang'), 'pt-BR')
    assert.equal(await portugueseLink.getAttribute('lang'), 'pt-BR')
    assert.isNull(await portugueseLink.getAttribute('aria-current'))

    await englishLink.click()
    await page.assertPath(route('localized.home', { locale: 'en' }))
    assert.equal(
      await page
        .locator('footer')
        .getByRole('navigation', { name: 'Language', exact: true })
        .getByRole('link', { name: 'English', exact: true })
        .getAttribute('aria-current'),
      'page'
    )
  })

  test('navigates from the landing page to the editor in the current language', async ({
    visit,
    route,
  }) => {
    const page = await visit(route('localized.home', { locale: 'en' }))
    await page.setViewportSize({ width: 360, height: 640 })
    await page.getByRole('link', { name: 'Make my zine', exact: true }).click()

    await page.assertPath(route('localized.editor', { locale: 'en' }))
    await page.assertTitleContains('Online Zine Editor — Free 8-Page A4 Layout Tool')
    await page.assertVisible(page.getByRole('heading', { name: 'Zine editor', exact: true }))
  })

  test('activates the fold stage when clicking the header How it folds link on home', async ({
    visit,
    route,
  }) => {
    const page = await visit(route('localized.home', { locale: 'en' }))
    await page.setViewportSize({ width: 1280, height: 900 })

    await page.getByRole('link', { name: 'How it folds', exact: true }).click()
    await page.assertVisible(
      page.getByRole('heading', { name: 'Lengthwise first, then into quarters.', exact: true })
    )
  })

  test('steps through the cutting-mat folding stages and flips pages in the home reader', async ({
    visit,
    route,
  }) => {
    const page = await visit(route('localized.home', { locale: 'en' }))

    await page.assertVisible(
      page.getByRole('heading', { name: 'Free online A4 zine maker.', exact: true })
    )

    await page.getByTestId('stage-step-doblar').click()
    await page.assertVisible(
      page.getByRole('heading', { name: 'Lengthwise first, then into quarters.', exact: true })
    )

    await page.getByTestId('stage-step-cortar').click()
    await page.assertVisible(
      page.getByRole('heading', { name: 'Three folds and one cut.', exact: true })
    )

    await page.getByTestId('stage-step-leer').click()
    await page.assertVisible(page.getByTestId('home-reader-stage'))
    await page.assertVisible(page.getByText('Pages 2–3 of 8', { exact: true }))

    await page.getByRole('button', { name: 'Next spread', exact: true }).click()
    await page.assertVisible(page.getByText('Pages 4–5 of 8', { exact: true }))
  })

  test('can return to the cutting instructions from the compact home reader', async ({
    visit,
    route,
  }) => {
    const page = await visit(route('localized.home', { locale: 'en' }))
    await page.setViewportSize({ width: 740, height: 820 })
    await page.getByTestId('stage-step-leer').click()
    await page.assertVisible(page.getByTestId('home-reader-stage'))
    await page.getByTestId('stage-step-cortar').click()
    await page.assertVisible(
      page.getByRole('heading', { name: 'Three folds and one cut.', exact: true })
    )
  })

  test('downloads a non-empty printable A4 PDF of the house zine from the home page', async ({
    visit,
    route,
    assert,
  }) => {
    const page = await visit(route('localized.home', { locale: 'en' }))

    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: 'Print this sheet', exact: true }).click(),
    ])
    const downloadPath = await download.path()

    assert.equal(download.suggestedFilename(), 'fanzines-issue-0-a4.pdf')
    assert.isNotNull(downloadPath)
    assert.isAbove(statSync(downloadPath!).size, 1000)
  })

  test('loads compact responsive house images and defers below-the-fold template SVG images on mobile', async ({
    browser,
    route,
    cleanup,
    assert,
  }) => {
    const mobileContext = await browser.newContext({
      baseURL: `http://${process.env.HOST}:${process.env.PORT}`,
      viewport: { width: 412, height: 823 },
      deviceScaleFactor: 2,
    })
    cleanup(() => mobileContext.close())

    const page = await mobileContext.newPage()
    const requestedImages = new Set<string>()
    mobileContext.on('request', (request) => {
      const { pathname } = new URL(request.url())
      if (pathname.startsWith('/images/')) {
        requestedImages.add(pathname)
      }
    })

    await page.goto(route('home'))
    await waitForAppServiceWorker(page)
    await page.waitForLoadState('networkidle')

    const preload = page.locator('head link[rel="preload"][as="image"]')
    const coverImg = page.locator('.pliego-sheet .is-p1 img').first()
    assert.equal(await preload.getAttribute('imagesrcset'), await coverImg.getAttribute('srcset'))
    assert.equal(await preload.getAttribute('imagesizes'), await coverImg.getAttribute('sizes'))
    assert.isNull(await preload.getAttribute('href'))

    assert.isTrue(requestedImages.has('/images/house/cover-240.webp'))
    assert.isTrue(requestedImages.has('/images/house/bar-240.webp'))
    assert.isTrue(requestedImages.has('/images/house/arch-120.webp'))
    assert.isTrue(requestedImages.has('/images/house/market-240.webp'))

    assert.isFalse(requestedImages.has('/images/house/cover.webp'))
    assert.isFalse(requestedImages.has('/images/house/bar.webp'))
    assert.isFalse(requestedImages.has('/images/house/arch.webp'))
    assert.isFalse(requestedImages.has('/images/house/market.webp'))

    assert.isFalse(requestedImages.has('/images/templates/photo-sunlit.webp'))
    assert.isFalse(requestedImages.has('/images/templates/recipe-kitchen.webp'))
    assert.isFalse(requestedImages.has('/images/templates/botanical-specimen.webp'))

    for (const expected of [
      { index: 0, href: '/images/templates/photo-sunlit.webp' },
      { index: 1, href: '/images/templates/recipe-kitchen.webp' },
      { index: 3, href: '/images/templates/botanical-specimen.webp' },
    ]) {
      const card = page.locator('.templates-band .tpl-card').nth(expected.index)
      await card.scrollIntoViewIfNeeded()
      await card.locator(`svg image[href="${expected.href}"]`).waitFor({ state: 'attached' })
    }

    const closingImg = page.locator('.closing-photo img')
    await closingImg.scrollIntoViewIfNeeded()
    await page.waitForLoadState('networkidle')
    const closingCurrentSrc = await closingImg.evaluate(
      (element) => (element as { currentSrc: string }).currentSrc
    )
    assert.isTrue(closingCurrentSrc.endsWith('/images/house/market-760.webp'))
    assert.isFalse(requestedImages.has('/images/house/market.webp'))
  })

  test('serves static SEO files and omits removed starter-kit auth routes', async ({
    visit,
    route,
    assert,
  }) => {
    const page = await visit(route('home'))
    const sitemapResponse = await page.context().request.get('/sitemap.xml')
    const sitemapBody = await sitemapResponse.text()

    assert.equal(sitemapResponse.status(), 200)
    assert.include(sitemapResponse.headers()['content-type'] ?? '', 'xml')
    assert.include(sitemapBody, '<urlset')
    assert.include(sitemapBody, 'hreflang="x-default"')
    assert.include(sitemapBody, 'hreflang="es"')
    assert.include(sitemapBody, 'hreflang="en"')
    assert.include(sitemapBody, 'hreflang="fr"')
    assert.include(sitemapBody, 'hreflang="pt"')
    assert.include(sitemapBody, 'hreflang="pt-BR"')
    assert.notInclude(sitemapBody, 'hreflang="es-CO"')
    assert.notInclude(sitemapBody, 'hreflang="en-US"')
    assert.notInclude(sitemapBody, 'hreflang="fr-FR"')
    assert.include(sitemapBody, '<loc>https://fanzines.app/</loc>')
    assert.include(sitemapBody, '/editor</loc>')
    assert.include(sitemapBody, '/templates</loc>')
    assert.include(sitemapBody, '/guide</loc>')
    assert.include(sitemapBody, '<loc>https://fanzines.app/en</loc>')
    assert.include(sitemapBody, '/en/editor</loc>')
    assert.include(sitemapBody, '/en/templates</loc>')
    assert.include(sitemapBody, '/en/guide</loc>')
    assert.include(sitemapBody, '<loc>https://fanzines.app/fr</loc>')
    assert.include(sitemapBody, '/fr/editor</loc>')
    assert.include(sitemapBody, '/fr/templates</loc>')
    assert.include(sitemapBody, '/fr/guide</loc>')
    assert.include(sitemapBody, '<loc>https://fanzines.app/pt-br</loc>')
    assert.include(sitemapBody, '/pt-br/editor</loc>')
    assert.include(sitemapBody, '/pt-br/templates</loc>')
    assert.include(sitemapBody, '/pt-br/guide</loc>')
    assert.notInclude(sitemapBody, '/privacy')
    assert.notInclude(sitemapBody, '/terms')

    const robotsResponse = await page.context().request.get('/robots.txt')
    const robotsBody = await robotsResponse.text()
    assert.equal(robotsResponse.status(), 200)
    assert.include(robotsBody, 'Disallow: /health')
    assert.include(robotsBody, 'Disallow: /admin')
    assert.include(robotsBody, 'Disallow: /zines')
    assert.notInclude(robotsBody, 'Disallow: /z/')
    assert.include(robotsBody, 'Sitemap: https://fanzines.app/sitemap.xml')

    const llmsResponse = await page.context().request.get('/llms.txt')
    const llmsBody = await llmsResponse.text()
    assert.equal(llmsResponse.status(), 200)
    assert.include(llmsBody, '# Fanzines')
    assert.include(llmsBody, '## Capabilities')
    assert.include(llmsBody, 'Print-ready A4 PDF')
    assert.include(llmsBody, 'Digital reading PDF')
    assert.include(llmsBody, 'Social carousel export')
    assert.include(llmsBody, '.fanzine')
    assert.include(llmsBody, '/z/:publicId')
    assert.include(llmsBody, '## Pages (Español · es)')
    assert.include(llmsBody, '## Pages (English · en)')
    assert.include(llmsBody, '## Pages (Français · fr)')
    assert.include(llmsBody, '## Pages (Português (Brasil) · pt-BR)')
    assert.notInclude(llmsBody, 'es-CO')
    assert.notInclude(llmsBody, 'en-US')
    assert.notInclude(llmsBody, 'fr-FR')
    assert.include(
      llmsBody,
      '[Free Online Zine Maker — 8-Page Printable A4 PDF | Fanzines](https://fanzines.app/en)'
    )
    assert.include(
      llmsBody,
      '[Online Zine Editor — Free 8-Page A4 Layout Tool | Fanzines](https://fanzines.app/en/editor)'
    )
    assert.include(
      llmsBody,
      '[Plantillas de fanzine A4 para imprimir (PDF gratis) | Fanzines](https://fanzines.app/templates)'
    )
    assert.include(llmsBody, 'Explora 9 plantillas de fanzine de 8 páginas')
    assert.include(llmsBody, 'https://fanzines.app/en/templates')
    assert.include(llmsBody, 'Browse 9 editable 8-page zine starter templates')
    assert.include(llmsBody, 'https://fanzines.app/fr/templates')
    assert.include(llmsBody, 'Explorez 9 modèles de fanzine de 8 pages')
    assert.include(llmsBody, 'https://fanzines.app/pt-br/templates')
    assert.include(llmsBody, 'Explore 9 modelos de fanzine de 8 páginas')
    assert.include(llmsBody, 'https://fanzines.app/guide')
    assert.include(llmsBody, 'https://fanzines.app/en/guide')
    assert.include(llmsBody, 'https://fanzines.app/fr/guide')
    assert.include(llmsBody, 'https://fanzines.app/pt-br/guide')

    const removedResponse = await page.context().request.get('/dashboard')
    assert.equal(removedResponse.status(), 404)
  })

  test('renders full localized SEO metadata and JSON-LD graphs on landing pages', async ({
    visit,
    route,
    assert,
  }) => {
    const page = await visit(route('home'))
    const html = await page.content()

    assert.include(html, 'dir="ltr"')
    assert.include(html, 'lang="es"')
    assert.notInclude(html, 'lang="es-CO"')
    assert.include(html, 'hreflang="es"')
    assert.include(html, 'hreflang="en"')
    assert.include(html, 'hreflang="fr"')
    assert.include(html, 'hreflang="pt"')
    assert.include(html, 'hreflang="pt-BR"')
    assert.include(html, 'hreflang="x-default"')
    assert.notInclude(html, 'hreflang="es-CO"')
    assert.notInclude(html, 'hreflang="en-US"')
    assert.notInclude(html, 'hreflang="fr-FR"')
    assert.include(html, 'og:locale" content="es_LA"')
    assert.notInclude(html, 'es_CO')
    assert.include(html, 'og:locale:alternate" content="en_US"')
    assert.include(html, 'og:locale:alternate" content="fr_FR"')
    assert.include(html, 'og:locale:alternate" content="pt_BR"')
    assert.include(html, 'rel="describedby" href="/llms.txt"')
    const appJsonLd = (await page.locator('#fanzines-jsonld').textContent()) ?? ''
    const graphJsonLd = (await page.locator('#fanzines-graph-jsonld').textContent()) ?? ''
    assert.include(appJsonLd, '"inLanguage":"es"')
    assert.notInclude(appJsonLd, 'es-CO')
    assert.include(graphJsonLd, '"inLanguage":"es"')
    assert.notInclude(graphJsonLd, 'es-CO')
    assert.include(html, '"@type":"WebApplication"')
    assert.include(html, '"isAccessibleForFree":true')
    assert.include(html, '"@type":"Offer"')
    assert.include(html, '"price":"0"')
    assert.include(graphJsonLd, '"@type":"WebSite"')
    assert.include(graphJsonLd, '"@type":"WebPage"')
    assert.include(graphJsonLd, '"@type":"FAQPage"')
    assert.include(graphJsonLd, 'PocketMod')
    assert.include(graphJsonLd, 'Bookbinder JS')
    assert.notInclude(graphJsonLd, '{pocketmod}')
    assert.notInclude(graphJsonLd, '{bookbinder}')

    const appData = JSON.parse(appJsonLd) as { featureList: string[] }
    assert.equal(appData.featureList.length, 9)
    assert.isTrue(
      appData.featureList.some((item) => item.includes('PDF digital')),
      'featureList should include digital reading PDF'
    )
    assert.isTrue(
      appData.featureList.some((item) => item.includes('carrusel')),
      'featureList should include social carousel export'
    )
    assert.isTrue(
      appData.featureList.some((item) => item.includes('.fanzine')),
      'featureList should include editable .fanzine files'
    )
    assert.isTrue(
      appData.featureList.some((item) => item.includes('nube')),
      'featureList should include cloud drafts'
    )
    assert.isTrue(
      appData.featureList.some((item) => item.includes('Enlaces compartibles')),
      'featureList should include shareable digital zine links'
    )

    const graphData = JSON.parse(graphJsonLd) as {
      '@graph': Array<{ '@type': string; 'mainEntity'?: Array<{ name: string }> }>
    }
    const faqNode = graphData['@graph'].find((node) => node['@type'] === 'FAQPage')
    assert.exists(faqNode)
    const jsonLdQuestions = (faqNode?.mainEntity ?? []).map((entry) => entry.name)
    assert.equal(jsonLdQuestions.length, 7)

    const visibleQuestions = await page.locator('.faq-question span:last-child').allTextContents()
    assert.deepEqual(visibleQuestions, jsonLdQuestions)
  })

  test('serves localized PNG Open Graph images and dimensions in SSR HTML for {locale}')
    .with([
      { locale: 'es', imagePath: '/images/og-fanzines.png' },
      { locale: 'en', imagePath: '/images/og-fanzines-en.png' },
      { locale: 'fr', imagePath: '/images/og-fanzines-fr.png' },
      { locale: 'pt-br', imagePath: '/images/og-fanzines-pt-br.png' },
    ])
    .run(async ({ route, browserContext, assert }, { locale, imagePath }) => {
      const targetUrl = locale === 'es' ? route('home') : route('localized.home', { locale })
      const pageResponse = await browserContext.request.get(targetUrl)
      assert.equal(pageResponse.status(), 200)

      const html = await pageResponse.text()
      const expectedImageUrl = `https://fanzines.app${imagePath}`

      assert.include(html, `property="og:image" content="${expectedImageUrl}"`)
      assert.include(html, 'property="og:image:type" content="image/png"')
      assert.include(html, 'property="og:image:width" content="1200"')
      assert.include(html, 'property="og:image:height" content="630"')
      assert.include(html, `name="twitter:image" content="${expectedImageUrl}"`)
      assert.include(html, 'name="twitter:image:alt"')
      assert.include(html, `"image":"${expectedImageUrl}"`)

      const imageResponse = await browserContext.request.get(imagePath)
      assert.equal(imageResponse.status(), 200)
      assert.include(imageResponse.headers()['content-type'] ?? '', 'image/png')
    })

  test('keeps reciprocal hreflang and x-default alternates aligned between HTML head and sitemap.xml', async ({
    browserContext,
    assert,
  }) => {
    const sitemapResponse = await browserContext.request.get('/sitemap.xml')
    assert.equal(sitemapResponse.status(), 200)
    const sitemapBody = await sitemapResponse.text()

    const urlBlocks = [...sitemapBody.matchAll(/<url>([\s\S]*?)<\/url>/g)]
    assert.equal(urlBlocks.length, 16)

    for (const block of urlBlocks) {
      const content = block[1]
      const locMatch = content.match(/<loc>([^<]+)<\/loc>/)
      assert.exists(locMatch)
      const loc = locMatch![1]
      const pathname = new URL(loc).pathname

      const sitemapAlternates = [
        ...content.matchAll(/<xhtml:link rel="alternate" hreflang="([^"]+)" href="([^"]+)" \/>/g),
      ]
        .map((match) => `${match[1]}=${match[2]}`)
        .sort()

      assert.equal(sitemapAlternates.length, 6, `Expected 6 hreflang entries for ${loc}`)

      const pageResponse = await browserContext.request.get(pathname)
      assert.equal(pageResponse.status(), 200)
      const html = await pageResponse.text()

      const headAlternates = [...html.matchAll(/<link\b[^>]*rel="alternate"[^>]*>/g)]
        .map((match) => {
          const hreflang = match[0].match(/hreflang="([^"]+)"/)?.[1]
          const href = match[0].match(/href="([^"]+)"/)?.[1]
          return hreflang && href ? `${hreflang}=${href}` : null
        })
        .filter((entry): entry is string => entry !== null)
        .sort()

      assert.deepEqual(
        headAlternates,
        sitemapAlternates,
        `HTML head hreflang alternates do not match sitemap.xml for ${loc}`
      )
    }
  })

  test('renders WebApplication JSON-LD without FAQPage on the editor page', async ({
    visit,
    route,
    assert,
  }) => {
    const page = await visit(route('editor'))
    const graphJsonLd = (await page.locator('#fanzines-graph-jsonld').textContent()) ?? ''

    assert.include(await page.content(), '"@type":"WebApplication"')
    assert.notInclude(graphJsonLd, '"@type":"FAQPage"')
  })

  test('omits render-blocking Google Fonts stylesheets from SSR HTML on {pageName}')
    .with([
      { pageName: 'home' as const, hasPreconnect: false, hasEditorCss: false },
      { pageName: 'guide' as const, hasPreconnect: false, hasEditorCss: false },
      { pageName: 'privacy' as const, hasPreconnect: false, hasEditorCss: false },
      { pageName: 'templates' as const, hasPreconnect: true, hasEditorCss: false },
      { pageName: 'editor' as const, hasPreconnect: true, hasEditorCss: true },
    ])
    .run(async ({ browserContext, route, assert }, { pageName, hasPreconnect, hasEditorCss }) => {
      const response = await browserContext.request.get(route(pageName))
      const html = await response.text()

      assert.equal(response.status(), 200)
      assert.notMatch(html, /<link[^>]+rel="stylesheet"[^>]+fonts\.googleapis\.com/i)
      assert.equal(
        html.includes('rel="preconnect" href="https://fonts.googleapis.com"'),
        hasPreconnect
      )

      const isBuiltAssets = /\/assets\/[^"]+\.css/.test(html)
      if (hasEditorCss) {
        assert.match(html, /\/(?:assets\/editor-[^"]+\.css|inertia\/css\/editor\.css)/)
      } else if (isBuiltAssets) {
        // Vite's dev module graph walks import.meta.glob dynamic edges across routes;
        // production builds isolate editor CSS via manifest static imports.
        assert.notMatch(html, /\/assets\/(?:editor|zine_editor)-[^"]+\.css/)
      }

      const stylesheetHrefs = Array.from(
        html.matchAll(/<link[^>]+rel="stylesheet"[^>]+href="([^"]+)"/gi),
        (match) => match[1]
      )
      assert.equal(
        new Set(stylesheetHrefs).size,
        stylesheetHrefs.length,
        `duplicate stylesheet tags found on ${pageName}: ${stylesheetHrefs.join(', ')}`
      )
    })

  test('loads editor web fonts stylesheet on mount on {pageName}')
    .with([{ pageName: 'editor' as const }, { pageName: 'templates' as const }])
    .run(async ({ visit, route }, { pageName }) => {
      const page = await visit(route(pageName))
      await page.assertExists('link[data-zine-fonts="editor"][rel="stylesheet"]')
    })

  test('loads home preview web fonts lazily when scrolling to the templates showcase', async ({
    visit,
    route,
  }) => {
    const page = await visit(route('home'))
    await page.locator('#home-templates-title').scrollIntoViewIfNeeded()
    await page.assertExists('link[data-zine-fonts="home-preview"][rel="stylesheet"]')
  })

  test('renders page-specific WebPage JSON-LD without FAQPage on {doc}')
    .with([
      { doc: 'privacy' as const, path: 'https://fanzines.app/privacy' },
      { doc: 'terms' as const, path: 'https://fanzines.app/terms' },
    ])
    .run(async ({ visit, route, assert }, { doc, path }) => {
      const page = await visit(route(doc))
      const graphJsonLd = (await page.locator('#fanzines-graph-jsonld').textContent()) ?? ''

      assert.include(graphJsonLd, `"url":"${path}"`)
      assert.notInclude(graphJsonLd, '"@type":"FAQPage"')
    })

  test('navigates from the landing footer to {doc}')
    .with([
      {
        doc: 'privacy' as const,
        linkName: 'Privacidad',
        heading: 'Política de privacidad.',
      },
      {
        doc: 'terms' as const,
        linkName: 'Condiciones de uso',
        heading: 'Condiciones de uso.',
      },
    ])
    .run(async ({ visit, route }, { doc, linkName, heading }) => {
      const page = await visit(route('home'))

      await page.getByRole('link', { name: linkName, exact: true }).click()
      await page.assertPath(route(doc))
      await page.assertVisible(page.getByRole('heading', { name: heading, exact: true }))
    })

  test('switches from privacy to terms via the legal tabs', async ({ visit, route }) => {
    const page = await visit(route('localized.privacy', { locale: 'en' }))

    await page.getByRole('link', { name: 'Terms of Use', exact: true }).first().click()
    await page.assertPath(route('localized.terms', { locale: 'en' }))
    await page.assertVisible(page.getByRole('heading', { name: 'Terms of use.', exact: true }))
  })

  test('switches language on the privacy page from Spanish to English', async ({
    visit,
    route,
  }) => {
    const page = await visit(route('privacy'))

    await page.getByRole('button', { name: 'Idioma: Español', exact: true }).first().click()
    await page.getByRole('menuitem', { name: 'English', exact: true }).click()

    await page.assertPath(route('localized.privacy', { locale: 'en' }))
    await page.assertVisible(page.getByRole('heading', { name: 'Privacy policy.', exact: true }))
  })

  test('switches language on the terms page from English to French', async ({ visit, route }) => {
    const page = await visit(route('localized.terms', { locale: 'en' }))

    await page.getByRole('button', { name: 'Language: English', exact: true }).first().click()
    await page.getByRole('menuitem', { name: 'Français', exact: true }).click()

    await page.assertPath(route('localized.terms', { locale: 'fr' }))
    await page.assertVisible(
      page.getByRole('heading', { name: "Conditions d'utilisation.", exact: true })
    )
  })

  test('permanently redirects legacy {from} to {to}')
    .with([
      { from: '/es', to: '/' },
      { from: '/es/', to: '/' },
      { from: '/es/editor', to: '/editor' },
      { from: '/es/editor/', to: '/editor' },
      { from: '/es/templates', to: '/templates' },
      { from: '/es/templates/', to: '/templates' },
      { from: '/plantillas', to: '/templates' },
      { from: '/es/plantillas', to: '/templates' },
      { from: '/plantillas?ref=gsc', to: '/templates?ref=gsc' },
      { from: '/fr/modeles', to: '/fr/templates' },
      { from: '/pt-br/modelos', to: '/pt-br/templates' },
      { from: '/es/privacy', to: '/privacy' },
      { from: '/es/terms', to: '/terms' },
      { from: '/es/guide', to: '/guide' },
      { from: '/guia', to: '/guide' },
      { from: '/es/guia', to: '/guide' },
      { from: '/como-hacer-un-fanzine', to: '/guide' },
      { from: '/es/como-hacer-un-fanzine', to: '/guide' },
      { from: '/en/how-to-make-a-zine', to: '/en/guide' },
      { from: '/fr/comment-faire-un-fanzine', to: '/fr/guide' },
      { from: '/pt-br/guia', to: '/pt-br/guide' },
      { from: '/pt-br/como-fazer-um-fanzine', to: '/pt-br/guide' },
      { from: '/es?ref=gsc', to: '/?ref=gsc' },
    ])
    .run(async ({ browserContext, assert }, { from, to }) => {
      const response = await browserContext.request.get(from, { maxRedirects: 0 })

      assert.equal(response.status(), 301)
      assert.equal(response.headers()['location'], to)
    })

  test('renders Article, HowTo, WebPage, and FAQPage JSON-LD and SEO metadata on the guide page', async ({
    visit,
    route,
    assert,
  }) => {
    const page = await visit(route('guide'))

    await page.assertPath(route('guide'))
    await page.assertTitleContains('Cómo hacer y doblar un fanzine de 8 páginas en una hoja A4')
    await page.assertVisible(
      page.getByRole('heading', {
        name: 'Imposición de páginas: por qué la mitad sale al revés',
        exact: true,
      })
    )

    const html = await page.content()
    assert.include(html, 'rel="canonical" href="https://fanzines.app/guide"')
    assert.include(html, 'hreflang="x-default" href="https://fanzines.app/guide"')
    assert.include(html, 'hreflang="en" href="https://fanzines.app/en/guide"')
    assert.include(html, 'hreflang="fr" href="https://fanzines.app/fr/guide"')
    assert.include(html, 'hreflang="pt-BR" href="https://fanzines.app/pt-br/guide"')
    assert.include(html, 'property="og:type" content="article"')

    const graphJsonLd = (await page.locator('#fanzines-graph-jsonld').textContent()) ?? ''
    assert.include(graphJsonLd, '"@type":"WebPage"')
    assert.include(graphJsonLd, '"@type":"Article"')
    assert.include(graphJsonLd, '"@type":"HowTo"')
    assert.include(graphJsonLd, '"@type":"FAQPage"')
    assert.include(graphJsonLd, '"url":"https://fanzines.app/guide"')
  })

  test('switches language on the guide page from Spanish to English', async ({ visit, route }) => {
    const page = await visit(route('guide'))

    await page.getByRole('button', { name: 'Idioma: Español', exact: true }).first().click()
    await page.getByRole('menuitem', { name: 'English', exact: true }).click()

    await page.assertPath(route('localized.guide', { locale: 'en' }))
    await page.assertTitleContains('How to make and fold an 8-page A4 zine')
    await page.assertVisible(
      page.getByRole('heading', {
        name: 'Page imposition: why half the panels are upside down',
        exact: true,
      })
    )
  })

  test('navigates from {fromLabel} to {toLabel} via the guide links')
    .with([
      {
        fromLabel: 'home',
        toLabel: 'guide',
        fromRoute: 'localized.home' as const,
        toRoute: 'localized.guide' as const,
        linkName: 'Read the full printing & folding guide',
      },
      {
        fromLabel: 'templates',
        toLabel: 'guide',
        fromRoute: 'localized.templates' as const,
        toRoute: 'localized.guide' as const,
        linkName: 'Read the step-by-step printing & folding guide',
      },
      {
        fromLabel: 'guide',
        toLabel: 'templates',
        fromRoute: 'localized.guide' as const,
        toRoute: 'localized.templates' as const,
        linkName: 'Browse 9 A4 templates',
      },
      {
        fromLabel: 'guide',
        toLabel: 'editor',
        fromRoute: 'localized.guide' as const,
        toRoute: 'localized.editor' as const,
        linkName: 'Open the free editor',
      },
    ])
    .run(async ({ visit, route }, { fromRoute, toRoute, linkName }) => {
      const page = await visit(route(fromRoute, { locale: 'en' }))

      await page.getByRole('link', { name: linkName, exact: true }).click()
      await page.assertPath(route(toRoute, { locale: 'en' }))
    })
})

test.group('Fanzines editor', () => {
  test('opens the file picker from a small phone canvas', async ({ visit, route }) => {
    const page = await visit(route('localized.editor', { locale: 'en' }))
    await page.setViewportSize({ width: 320, height: 568 })
    const [chooser] = await Promise.all([
      page.waitForEvent('filechooser'),
      page.getByRole('button', { name: 'Open .fanzine', exact: true }).click(),
    ])
    await chooser.setFiles([])
    await page.assertVisible(page.getByRole('button', { name: 'Start blank', exact: true }))
  })

  test('starts a title on a landscape phone and keeps it editable after rotation', async ({
    visit,
    route,
  }) => {
    const page = await visit(route('localized.editor', { locale: 'en' }))
    await page.setViewportSize({ width: 844, height: 390 })
    await page.getByRole('button', { name: '+ Text', exact: true }).click()
    const title = page.getByLabel('Edit the zine text', { exact: true })
    await title.fill('First edition')
    await page.setViewportSize({ width: 390, height: 844 })
    await page.assertInputValue(title, 'First edition')
  })

  test('returns home from the tablet editor toolbar', async ({ visit, route }) => {
    const page = await visit(route('editor'))
    await page.setViewportSize({ width: 1024, height: 768 })
    await page.getByTestId('active-page').waitFor()
    await page.getByRole('link', { name: 'Fanzines inicio', exact: true }).click()
    await page.assertPath(route('home'))
  })

  test('renders the compact brand status on desktop, hides it on mobile, and links back home', async ({
    visit,
    route,
  }) => {
    const page = await visit(route('localized.editor', { locale: 'en' }))
    await page.setViewportSize({ width: 1440, height: 900 })

    const topbar = page.getByTestId('editor-topbar')
    await page.assertVisible(topbar.getByRole('heading', { name: 'Zine editor', exact: true }))
    await page.assertVisible(topbar.getByText('A4 · 8 pages', { exact: true }))
    await page.assertVisible(topbar.getByRole('button', { name: 'Review', exact: true }))
    await page.assertNotExists(
      topbar.getByRole('button', { name: 'Review and print', exact: true })
    )

    await page.setViewportSize({ width: 1024, height: 900 })
    await page.assertNotVisible(topbar.getByText('A4 · 8 pages', { exact: true }))

    await page.setViewportSize({ width: 390, height: 844 })
    await page.assertNotVisible(topbar.getByText('A4 · 8 pages', { exact: true }))

    await topbar.getByRole('link', { name: 'Fanzines home', exact: true }).click()
    await page.assertPath(route('localized.home', { locale: 'en' }))
  })

  test('adds text and updates the filled page counter', async ({ visit, route }) => {
    const page = await visit(route('localized.editor', { locale: 'en' }))

    await page.assertVisible(page.getByRole('button', { name: 'Text', exact: true }))
    await page.getByRole('button', { name: 'Text', exact: true }).click()

    const textInput = page.getByLabel('Edit the zine text', { exact: true })
    await page.assertVisible(textInput)
    await textInput.fill('Hello Zine')
    await textInput.press('Control+Enter')

    await page.assertNotVisible(textInput)
    await page.assertVisible(page.getByText('1 of 8 pages', { exact: true }))
  })

  test('cancels inline text editing on Escape and keeps the text element selected', async ({
    visit,
    route,
  }) => {
    const page = await visit(route('localized.editor', { locale: 'en' }))

    await page.getByRole('button', { name: 'Text', exact: true }).click()

    const textInput = page.getByLabel('Edit the zine text', { exact: true })
    await page.assertVisible(textInput)
    await textInput.fill('Uncommitted draft')
    await textInput.press('Escape')

    await page.assertNotVisible(textInput)
    await page.assertVisible(
      page.getByTestId('inspector-breadcrumb').getByText('Text', { exact: true })
    )
    await page.assertVisible(page.getByText('1 of 8 pages', { exact: true }))
  })

  test('removes an empty text element when cleared and blurred', async ({ visit, route }) => {
    const page = await visit(route('localized.editor', { locale: 'en' }))

    await page.getByRole('button', { name: 'Text', exact: true }).click()

    const textInput = page.getByLabel('Edit the zine text', { exact: true })
    await page.assertVisible(textInput)
    await textInput.fill('   ')
    await page.getByRole('heading', { name: 'Front cover', exact: true }).click()

    await page.assertNotVisible(textInput)
    await page.assertVisible(page.getByText('0 of 8 pages', { exact: true }))
    await page.assertNotExists(page.getByRole('button', { name: 'Start blank', exact: true }))
  })

  test('adds a shape, sets a custom hex color, and deletes it with the keyboard', async ({
    visit,
    route,
  }) => {
    const page = await visit(route('localized.editor', { locale: 'en' }))

    await page.getByRole('button', { name: 'Shape', exact: true }).click()
    await page.getByRole('menuitem', { name: 'Rectangle', exact: true }).click()

    await page.assertVisible(
      page.getByTestId('inspector-breadcrumb').getByText('Rectangle', { exact: true })
    )
    await page.assertVisible(page.getByText('1 of 8 pages', { exact: true }))

    const customFillButton = page.getByRole('button', { name: 'Custom color', exact: true }).first()
    await customFillButton.click()

    const hexInput = page.getByLabel('Hex code', { exact: true })
    await page.assertVisible(hexInput)
    await hexInput.fill('#112233')
    await hexInput.press('Enter')

    await page.assertVisible(
      page.getByRole('button', { name: 'Custom color #112233, selected', exact: true })
    )

    await hexInput.press('Escape')
    await page.assertNotVisible(hexInput)

    await page.keyboard.press('Delete')
    await page.assertVisible(page.getByText('0 of 8 pages', { exact: true }))
  })

  test('uploads an image file and resets the zine after confirmation', async ({ visit, route }) => {
    const page = await visit(route('localized.editor', { locale: 'en' }))
    const fixturePath = app.makePath('tests/fixtures/blue-600x300.png')

    const fileChooserPromise = page.waitForEvent('filechooser')
    await page.getByRole('button', { name: 'Choose photos', exact: true }).click()
    const fileChooser = await fileChooserPromise
    await fileChooser.setFiles(fixturePath)

    await page.assertVisible(
      page.getByTestId('inspector-breadcrumb').getByText('Image', { exact: true })
    )
    await page.assertVisible(page.getByText('1 of 8 pages', { exact: true }))

    page.once('dialog', (dialog) => dialog.accept())
    await page.getByRole('button', { name: 'Reset zine', exact: true }).click()

    await page.assertVisible(page.getByText('0 of 8 pages', { exact: true }))
  })

  test('applies a page layout and undoes it via the toast action', async ({ visit, route }) => {
    const page = await visit(route('localized.editor', { locale: 'en' }))

    await page.getByRole('tab', { name: 'Layouts', exact: true }).click()
    await page
      .getByRole('button', { name: 'Add Classic cover to the front cover', exact: true })
      .click()

    await page.assertVisible(page.getByText('1 of 8 pages', { exact: true }))
    await page.assertVisible(page.getByText('Layout added', { exact: true }))

    await page.getByRole('status').getByRole('button', { name: 'Undo', exact: true }).click()
    await page.assertVisible(page.getByText('0 of 8 pages', { exact: true }))
  })

  test('applies and restores the page background when adding and undoing a colored layout', async ({
    visit,
    route,
    assert,
  }) => {
    const page = await visit(route('localized.editor', { locale: 'en' }))
    await page.setViewportSize({ width: 1440, height: 900 })

    await page.getByRole('tab', { name: 'Layouts', exact: true }).click()
    await page
      .getByRole('button', { name: 'Add Manifesto cover to the front cover', exact: true })
      .click()

    await page.getByRole('tab', { name: 'Page', exact: true }).click()
    const backgroundGroup = page.getByRole('radiogroup', {
      name: 'Page background color',
      exact: true,
    })

    assert.isTrue(
      await backgroundGroup.getByRole('radio', { name: 'Ink black', exact: true }).isChecked()
    )

    await page.getByRole('status').getByRole('button', { name: 'Undo', exact: true }).click()
    assert.isTrue(
      await backgroundGroup.getByRole('radio', { name: 'White', exact: true }).isChecked()
    )
  })

  test('applies a whole-zine starter content on an empty zine in one click', async ({
    visit,
    route,
  }) => {
    const page = await visit(route('localized.editor', { locale: 'en' }))
    await page.setViewportSize({ width: 1440, height: 900 })

    await page
      .getByTestId('editor-topbar')
      .getByRole('button', { name: 'Templates', exact: true })
      .click()
    const templatesDialog = page.getByRole('dialog', { name: '8-page starters', exact: true })
    await page.assertVisible(templatesDialog)
    await templatesDialog
      .getByRole('button', { name: 'Start with Mini-comic', exact: true })
      .click()

    await page.assertNotVisible(templatesDialog)
    await page.assertVisible(page.getByText('8 of 8 pages', { exact: true }))
    await page.assertVisible(page.getByText('Starter applied: Mini-comic', { exact: true }))
  })

  test('applies a whole-zine starter paper texture on an empty zine', async ({
    visit,
    route,
    assert,
  }) => {
    const page = await visit(route('localized.editor', { locale: 'en' }))
    await page.setViewportSize({ width: 1440, height: 900 })

    await page
      .getByTestId('editor-topbar')
      .getByRole('button', { name: 'Templates', exact: true })
      .click()
    await page
      .getByRole('dialog', { name: '8-page starters', exact: true })
      .getByRole('button', { name: 'Start with Mini-comic', exact: true })
      .click()

    assert.isTrue(
      await page
        .getByRole('radiogroup', { name: 'Page paper texture', exact: true })
        .getByRole('radio', { name: 'Newsprint', exact: true })
        .isChecked()
    )
  })

  test('restores previous page content when undoing a whole-zine starter', async ({
    visit,
    route,
  }) => {
    const page = await visit(route('localized.editor', { locale: 'en' }))
    await page.setViewportSize({ width: 1440, height: 900 })

    await page
      .getByTestId('editor-topbar')
      .getByRole('button', { name: 'Templates', exact: true })
      .click()
    await page
      .getByRole('dialog', { name: '8-page starters', exact: true })
      .getByRole('button', { name: 'Start with Mini-comic', exact: true })
      .click()
    await page.getByRole('status').getByRole('button', { name: 'Undo', exact: true }).click()

    await page.assertVisible(page.getByText('0 of 8 pages', { exact: true }))
  })

  test('restores previous paper texture when undoing a whole-zine starter', async ({
    visit,
    route,
    assert,
  }) => {
    const page = await visit(route('localized.editor', { locale: 'en' }))
    await page.setViewportSize({ width: 1440, height: 900 })

    await page
      .getByTestId('editor-topbar')
      .getByRole('button', { name: 'Templates', exact: true })
      .click()
    await page
      .getByRole('dialog', { name: '8-page starters', exact: true })
      .getByRole('button', { name: 'Start with Mini-comic', exact: true })
      .click()
    await page.getByRole('status').getByRole('button', { name: 'Undo', exact: true }).click()

    assert.isTrue(
      await page
        .getByRole('radiogroup', { name: 'Page paper texture', exact: true })
        .getByRole('radio', { name: 'Clean', exact: true })
        .isChecked()
    )
  })

  test('asks for confirmation before applying a starter over existing content', async ({
    visit,
    route,
  }) => {
    const page = await visit(route('localized.editor', { locale: 'en' }))
    await page.setViewportSize({ width: 1440, height: 900 })

    await page.getByRole('button', { name: 'Text', exact: true }).click()
    const textInput = page.getByLabel('Edit the zine text', { exact: true })
    await page.assertVisible(textInput)
    await textInput.fill('Existing cover note')
    await textInput.press('ControlOrMeta+Enter')
    await page.keyboard.press('Escape')

    await page
      .getByTestId('editor-topbar')
      .getByRole('button', { name: 'Templates', exact: true })
      .click()
    const templatesDialog = page.getByRole('dialog', { name: '8-page starters', exact: true })
    await page.assertVisible(templatesDialog)
    await templatesDialog
      .getByRole('button', { name: 'Start with Photo zine', exact: true })
      .click()

    const confirmDialog = page.getByRole('dialog', {
      name: 'Replace your zine with Photo zine?',
      exact: true,
    })
    await page.assertNotVisible(templatesDialog)
    await page.assertVisible(confirmDialog)
    await page.assertVisible(page.getByText('1 of 8 pages', { exact: true }))
  })

  test('replaces existing zine content when starter confirmation is accepted', async ({
    visit,
    route,
  }) => {
    const page = await visit(route('localized.editor', { locale: 'en' }))
    await page.setViewportSize({ width: 1440, height: 900 })

    await page.getByRole('button', { name: 'Text', exact: true }).click()
    const textInput = page.getByLabel('Edit the zine text', { exact: true })
    await page.assertVisible(textInput)
    await textInput.fill('Existing cover note')
    await textInput.press('ControlOrMeta+Enter')
    await page.keyboard.press('Escape')

    await page
      .getByTestId('editor-topbar')
      .getByRole('button', { name: 'Templates', exact: true })
      .click()
    await page
      .getByRole('dialog', { name: '8-page starters', exact: true })
      .getByRole('button', { name: 'Start with Photo zine', exact: true })
      .click()

    const confirmDialog = page.getByRole('dialog', {
      name: 'Replace your zine with Photo zine?',
      exact: true,
    })
    await confirmDialog.getByRole('button', { name: 'Replace zine', exact: true }).click()

    await page.assertNotVisible(confirmDialog)
    await page.assertVisible(page.getByText('8 of 8 pages', { exact: true }))
    await page.assertVisible(page.getByText('Starter applied: Photo zine', { exact: true }))
  })

  test('keeps existing zine content when starter confirmation is canceled', async ({
    visit,
    route,
  }) => {
    const page = await visit(route('localized.editor', { locale: 'en' }))
    await page.setViewportSize({ width: 1440, height: 900 })

    await page.getByRole('button', { name: 'Text', exact: true }).click()
    const textInput = page.getByLabel('Edit the zine text', { exact: true })
    await page.assertVisible(textInput)
    await textInput.fill('Existing cover note')
    await textInput.press('ControlOrMeta+Enter')
    await page.keyboard.press('Escape')

    await page
      .getByTestId('editor-topbar')
      .getByRole('button', { name: 'Templates', exact: true })
      .click()
    await page
      .getByRole('dialog', { name: '8-page starters', exact: true })
      .getByRole('button', { name: 'Start with Photo zine', exact: true })
      .click()

    const confirmDialog = page.getByRole('dialog', {
      name: 'Replace your zine with Photo zine?',
      exact: true,
    })
    await confirmDialog.getByRole('button', { name: 'Keep my zine', exact: true }).click()

    await page.assertNotVisible(confirmDialog)
    await page.getByTestId('active-page').dblclick({ position: { x: 180, y: 125 } })
    await page.assertVisible(textInput)
    await page.assertInputValue(textInput, 'Existing cover note')
  })

  test('restores existing zine content when undoing a confirmed starter replacement', async ({
    visit,
    route,
  }) => {
    const page = await visit(route('localized.editor', { locale: 'en' }))
    await page.setViewportSize({ width: 1440, height: 900 })

    await page.getByTestId('page-tile-p1').click()
    await page.getByRole('button', { name: 'Text', exact: true }).click()
    const textInput = page.getByLabel('Edit the zine text', { exact: true })
    await page.assertVisible(textInput)
    await textInput.fill('Keep page one')
    await textInput.press('ControlOrMeta+Enter')
    await page.keyboard.press('Escape')

    await page
      .getByTestId('editor-topbar')
      .getByRole('button', { name: 'Templates', exact: true })
      .click()
    await page
      .getByRole('dialog', { name: '8-page starters', exact: true })
      .getByRole('button', { name: 'Start with Photo zine', exact: true })
      .click()

    const confirmDialog = page.getByRole('dialog', {
      name: 'Replace your zine with Photo zine?',
      exact: true,
    })
    await confirmDialog.getByRole('button', { name: 'Replace zine', exact: true }).click()
    await page.getByRole('status').getByRole('button', { name: 'Undo', exact: true }).click()

    await page.assertVisible(page.getByRole('heading', { name: 'Page 1', exact: true }))
    await page.getByTestId('active-page').dblclick({ position: { x: 180, y: 125 } })
    await page.assertVisible(textInput)
    await page.assertInputValue(textInput, 'Keep page one')
  })

  test('preloads whole-zine starter pages from the template query parameter', async ({
    visit,
    route,
  }) => {
    const page = await visit(`${route('localized.editor', { locale: 'en' })}?template=collage-punk`)
    await page.setViewportSize({ width: 1440, height: 900 })

    await page.assertVisible(page.getByText('8 of 8 pages', { exact: true }))
    await page.assertVisible(page.getByText('Starter applied: Collage punk', { exact: true }))
  })

  test('preloads whole-zine starter paper texture from the template query parameter', async ({
    visit,
    route,
    assert,
  }) => {
    const page = await visit(`${route('localized.editor', { locale: 'en' })}?template=collage-punk`)
    await page.setViewportSize({ width: 1440, height: 900 })

    assert.isTrue(
      await page
        .getByRole('radiogroup', { name: 'Page paper texture', exact: true })
        .getByRole('radio', { name: 'Kraft', exact: true })
        .isChecked()
    )
  })

  test('navigates between pages and opens sheet review mode', async ({ visit, route }) => {
    const page = await visit(route('localized.editor', { locale: 'en' }))

    await page.getByTestId('page-tile-p1').click()
    await page.assertVisible(page.getByRole('heading', { name: 'Page 1', exact: true }))
    await page.assertVisible(page.getByTestId('facing-page'))

    await page.getByRole('button', { name: 'Review', exact: true }).click()
    await page.assertVisible(
      page.getByRole('heading', { name: 'Review before you download', exact: true })
    )
    await page.assertVisible(page.getByTestId('sheet-preview'))
  })

  test('switches between A4 sheet and reader preview in review mode', async ({
    visit,
    route,
    assert,
  }) => {
    const page = await visit(route('localized.editor', { locale: 'en' }))
    await page.setViewportSize({ width: 1440, height: 900 })

    await page.getByRole('button', { name: 'Review', exact: true }).click()
    await page.assertVisible(page.getByTestId('sheet-preview'))
    await page.assertVisible(page.getByText('A4 landscape · 297 × 210 mm', { exact: true }))

    const sheetButton = page.getByRole('button', { name: 'A4 sheet', exact: true })
    const readerButton = page.getByRole('button', { name: 'After folding', exact: true })
    assert.equal(await sheetButton.getAttribute('aria-pressed'), 'true')
    assert.equal(await readerButton.getAttribute('aria-pressed'), 'false')

    await readerButton.click()
    await page.assertVisible(page.getByTestId('reader-preview'))
    await page.assertNotVisible(page.getByTestId('sheet-preview'))
    await page.assertVisible(
      page.getByText('Folded preview · Download is one A4 sheet', { exact: true })
    )
    assert.equal(await readerButton.getAttribute('aria-pressed'), 'true')

    await sheetButton.click()
    await page.assertVisible(page.getByTestId('sheet-preview'))
    await page.assertNotVisible(page.getByTestId('reader-preview'))
    await page.assertVisible(page.getByText('A4 landscape · 297 × 210 mm', { exact: true }))
  })

  test('steps through all five reading spreads in review reader using buttons', async ({
    visit,
    route,
  }) => {
    const page = await visit(route('localized.editor', { locale: 'en' }))
    await page.setViewportSize({ width: 1440, height: 900 })

    await page.getByRole('button', { name: 'Review', exact: true }).click()
    await page.getByRole('button', { name: 'After folding', exact: true }).click()

    const previousButton = page.getByRole('button', { name: 'Previous spread', exact: true })
    const nextButton = page.getByRole('button', { name: 'Next spread', exact: true })

    await page.assertVisible(page.getByTestId('reader-page-front-cover'))
    await page.assertDisabled(previousButton)
    await page.assertNotDisabled(nextButton)

    await nextButton.click()
    await page.assertVisible(page.getByTestId('reader-page-p1'))
    await page.assertVisible(page.getByTestId('reader-page-p2'))
    await page.assertNotDisabled(previousButton)

    await nextButton.click()
    await page.assertVisible(page.getByTestId('reader-page-p3'))
    await page.assertVisible(page.getByTestId('reader-page-p4'))

    await nextButton.click()
    await page.assertVisible(page.getByTestId('reader-page-p5'))
    await page.assertVisible(page.getByTestId('reader-page-p6'))

    await nextButton.click()
    await page.assertVisible(page.getByTestId('reader-page-back-cover'))
    await page.assertDisabled(nextButton)

    await previousButton.click()
    await page.assertVisible(page.getByTestId('reader-page-p5'))
    await page.assertVisible(page.getByTestId('reader-page-p6'))

    await page.getByRole('button', { name: 'Pages 1–2', exact: true }).click()
    await page.assertVisible(page.getByTestId('reader-page-p1'))
    await page.assertVisible(page.getByTestId('reader-page-p2'))
  })

  test('navigates review reader spreads with keyboard arrows', async ({ visit, route }) => {
    const page = await visit(route('localized.editor', { locale: 'en' }))
    await page.setViewportSize({ width: 1440, height: 900 })

    await page.getByRole('button', { name: 'Review', exact: true }).click()
    await page.getByRole('button', { name: 'After folding', exact: true }).click()

    await page.assertVisible(page.getByTestId('reader-page-front-cover'))

    await page.keyboard.press('ArrowRight')
    await page.assertVisible(page.getByTestId('reader-page-p1'))
    await page.assertVisible(page.getByTestId('reader-page-p2'))

    await page.keyboard.press('ArrowRight')
    await page.assertVisible(page.getByTestId('reader-page-p3'))
    await page.assertVisible(page.getByTestId('reader-page-p4'))

    await page.keyboard.press('ArrowRight')
    await page.assertVisible(page.getByTestId('reader-page-p5'))
    await page.assertVisible(page.getByTestId('reader-page-p6'))

    await page.keyboard.press('ArrowRight')
    await page.assertVisible(page.getByTestId('reader-page-back-cover'))

    await page.keyboard.press('ArrowLeft')
    await page.assertVisible(page.getByTestId('reader-page-p5'))
    await page.assertVisible(page.getByTestId('reader-page-p6'))
  })

  test('returns to design mode on the clicked page from review reader', async ({
    visit,
    route,
  }) => {
    const page = await visit(route('localized.editor', { locale: 'en' }))
    await page.setViewportSize({ width: 1440, height: 900 })

    await page.getByRole('button', { name: 'Review', exact: true }).click()
    await page.getByRole('button', { name: 'After folding', exact: true }).click()

    await page.getByRole('button', { name: 'Pages 3–4', exact: true }).click()
    const pageFourButton = page.getByRole('button', { name: 'Edit page 4', exact: true })
    await page.assertVisible(pageFourButton)
    await pageFourButton.click()

    await page.assertNotVisible(page.getByTestId('reader-preview'))
    await page.assertVisible(page.getByRole('heading', { name: 'Page 4', exact: true }))
  })

  test('switches to reader preview and steps spreads on a mobile viewport', async ({
    visit,
    route,
  }) => {
    const page = await visit(route('localized.editor', { locale: 'en' }))
    await page.setViewportSize({ width: 360, height: 700 })

    await page.getByRole('button', { name: 'Review', exact: true }).click()
    await page.assertVisible(page.getByTestId('sheet-preview'))

    await page.getByRole('button', { name: 'After folding', exact: true }).click()
    await page.assertVisible(page.getByTestId('reader-preview'))
    await page.assertVisible(page.getByTestId('reader-page-front-cover'))

    await page.assertNotExists(page.getByTestId('page-tile-front-cover'))
    await page.getByRole('button', { name: 'Next spread', exact: true }).click()
    await page.assertVisible(page.getByTestId('reader-page-p1'))
    await page.assertVisible(page.getByTestId('reader-page-p2'))
  })

  test('turns review reader spreads on horizontal swipe without opening the editor', async ({
    visit,
    route,
  }) => {
    const page = await visit(route('localized.editor', { locale: 'en' }))
    await page.setViewportSize({ width: 1440, height: 900 })

    await page.getByRole('button', { name: 'Review', exact: true }).click()
    await page.getByRole('button', { name: 'After folding', exact: true }).click()

    const coverButton = page.getByTestId('reader-page-front-cover')
    await page.assertVisible(coverButton)

    // Swipe within the cover button: turns the page and suppresses the trailing edit click.
    await coverButton.dragTo(coverButton, {
      sourcePosition: { x: 180, y: 120 },
      targetPosition: { x: 40, y: 120 },
    })

    await page.assertVisible(page.getByTestId('reader-preview'))
    await page.assertVisible(page.getByTestId('reader-page-p1'))
    await page.assertVisible(page.getByTestId('reader-page-p2'))

    // Swipe that ends outside the reader stage (in the sidebar) still turns the spread.
    await page.getByTestId('reader-page-p1').dragTo(page.getByTestId('page-tile-p3'))

    await page.assertVisible(page.getByTestId('reader-preview'))
    await page.assertVisible(page.getByTestId('reader-page-p3'))
    await page.assertVisible(page.getByTestId('reader-page-p4'))
  })

  test('ignores reader arrow keys while the PDF ready dialog is open', async ({ visit, route }) => {
    const page = await visit(route('localized.editor', { locale: 'en' }))
    await page.setViewportSize({ width: 1440, height: 900 })

    await page.getByRole('button', { name: 'Text', exact: true }).first().click()
    await page.getByLabel('Edit the zine text', { exact: true }).fill('Cover')
    await page.getByRole('button', { name: 'Review', exact: true }).click()
    await page.getByRole('button', { name: 'After folding', exact: true }).click()
    await page.assertVisible(page.getByTestId('reader-page-front-cover'))

    const downloadPromise = page.waitForEvent('download')
    await page.getByRole('button', { name: 'Download A4 PDF', exact: true }).click()
    await downloadPromise

    const dialog = page.getByRole('dialog', { name: 'Your zine is ready', exact: true })
    await page.assertVisible(dialog)

    await page.keyboard.press('ArrowRight')
    await page.getByRole('button', { name: 'Close', exact: true }).click()
    await page.assertNotVisible(dialog)
    await page.assertVisible(page.getByTestId('reader-page-front-cover'))
  })

  test('downloads a non-empty A4 PDF and opens the fold-guide dialog', async ({
    visit,
    route,
    assert,
  }) => {
    const page = await visit(route('localized.editor', { locale: 'en' }))

    await page.getByRole('tab', { name: 'Layouts', exact: true }).click()
    await page
      .getByRole('button', { name: 'Add Classic cover to the front cover', exact: true })
      .click()
    await page.getByRole('button', { name: 'Review', exact: true }).click()
    await page.assertVisible(page.getByTestId('sheet-preview'))

    const downloadPromise = page.waitForEvent('download')
    await page.getByRole('button', { name: 'Download A4 PDF', exact: true }).click()
    const download = await downloadPromise
    const downloadPath = await download.path()

    assert.equal(download.suggestedFilename(), 'fanzine-a4.pdf')
    assert.isNotNull(downloadPath)
    assert.isAbove(statSync(downloadPath!).size, 1000)

    await page.assertVisible(page.getByRole('dialog', { name: 'Your zine is ready', exact: true }))
  })

  test('syncs the review preview and sidebar download CTA when switching export format', async ({
    visit,
    route,
    assert,
  }) => {
    const page = await visit(route('localized.editor', { locale: 'en' }))
    await page.setViewportSize({ width: 1440, height: 900 })

    await page.getByRole('button', { name: 'Review', exact: true }).click()
    await page.assertVisible(page.getByTestId('sheet-preview'))

    const topbar = page.getByTestId('editor-topbar')
    const reviewPanel = page.getByTestId('review-panel')
    await page.assertVisible(topbar.getByRole('button', { name: 'Back to editing', exact: true }))
    await page.assertNotExists(topbar.getByRole('button', { name: /Download/i }))
    await page.assertVisible(
      reviewPanel.getByRole('button', { name: 'Download A4 PDF', exact: true })
    )
    await page.assertNotVisible(
      reviewPanel.getByRole('button', { name: 'Download digital PDF', exact: true })
    )

    const formatGroup = page.getByRole('radiogroup', { name: 'Export format', exact: true })
    const printOption = formatGroup.getByRole('radio', { name: 'Print & fold (A4)', exact: true })
    const digitalOption = formatGroup.getByRole('radio', { name: 'Digital PDF', exact: true })
    assert.isTrue(await printOption.isChecked())

    await digitalOption.click()
    await page.assertVisible(page.getByTestId('reader-preview'))
    await page.assertNotVisible(page.getByTestId('sheet-preview'))
    await page.assertNotExists(topbar.getByRole('button', { name: /Download/i }))
    await page.assertVisible(
      reviewPanel.getByRole('button', { name: 'Download digital PDF', exact: true })
    )
    await page.assertNotVisible(
      reviewPanel.getByRole('button', { name: 'Download A4 PDF', exact: true })
    )
    assert.isTrue(await digitalOption.isChecked())

    await printOption.click()
    await page.assertVisible(page.getByTestId('sheet-preview'))
    await page.assertNotVisible(page.getByTestId('reader-preview'))
    await page.assertVisible(
      reviewPanel.getByRole('button', { name: 'Download A4 PDF', exact: true })
    )
  })

  test('downloads an 8-page reading-order digital PDF with portrait pages in order', async ({
    visit,
    route,
    assert,
  }) => {
    const page = await visit(route('localized.editor', { locale: 'en' }))
    await page.setViewportSize({ width: 1440, height: 900 })

    await applyDistinctPageColors(page)
    await page.getByRole('button', { name: 'Review', exact: true }).click()
    await page
      .getByRole('radiogroup', { name: 'Export format', exact: true })
      .getByRole('radio', { name: 'Digital PDF', exact: true })
      .click()

    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: 'Download digital PDF', exact: true }).click(),
    ])
    const downloadPath = await download.path()

    assert.equal(download.suggestedFilename(), 'fanzine-digital.pdf')
    assert.isNotNull(downloadPath)
    assert.isAbove(statSync(downloadPath!).size, 1000)

    const pdf = inspectPdf(downloadPath!)
    assert.equal(pdf.pageCount, 8)
    assert.lengthOf(pdf.pages, 8)

    for (const [index, pdfPage] of pdf.pages.entries()) {
      assert.equal(pdfPage.orientation, 'portrait')
      assert.closeTo(pdfPage.widthPt, DIGITAL_PORTRAIT_WIDTH_PT, 0.5)
      assert.closeTo(pdfPage.heightPt, DIGITAL_PAGE_HEIGHT_PT, 0.5)
      assert.lengthOf(pdfPage.images, 1)
      assert.closeTo(pdfPage.images[0].xPt, 0, 0.5)
      assert.equal(pdfPage.images[0].centerHex, DIGITAL_PAGE_COLORS[index].hex)
    }
  })

  test('opens the digital ready dialog after exporting the 8-page digital PDF', async ({
    visit,
    route,
  }) => {
    const page = await visit(route('localized.editor', { locale: 'en' }))
    await page.setViewportSize({ width: 1440, height: 900 })

    await page.getByRole('tab', { name: 'Layouts', exact: true }).click()
    await page
      .getByRole('button', { name: 'Add Classic cover to the front cover', exact: true })
      .click()
    await page.getByRole('button', { name: 'Review', exact: true }).click()
    await page
      .getByRole('radiogroup', { name: 'Export format', exact: true })
      .getByRole('radio', { name: 'Digital PDF', exact: true })
      .click()

    await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: 'Download digital PDF', exact: true }).click(),
    ])

    const dialog = page.getByRole('dialog', { name: 'Your digital PDF is ready', exact: true })
    await page.assertVisible(dialog)
    await page.assertVisible(dialog.getByText('fanzine-digital.pdf', { exact: true }))
    await page.assertVisible(dialog.getByText('8 single pages in reading order', { exact: true }))
    await page.assertNotVisible(
      dialog.getByText('Fold it lengthwise and cut only the red center line.', { exact: true })
    )
  })

  test('re-downloads the 8-page reading-order digital PDF from the digital ready dialog', async ({
    visit,
    route,
    assert,
  }) => {
    const page = await visit(route('localized.editor', { locale: 'en' }))
    await page.setViewportSize({ width: 1440, height: 900 })

    await applyDistinctPageColors(page)
    await page.getByRole('button', { name: 'Review', exact: true }).click()
    await page
      .getByRole('radiogroup', { name: 'Export format', exact: true })
      .getByRole('radio', { name: 'Digital PDF', exact: true })
      .click()

    await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: 'Download digital PDF', exact: true }).click(),
    ])

    const dialog = page.getByRole('dialog', { name: 'Your digital PDF is ready', exact: true })
    await page.assertVisible(dialog)

    const [redownload] = await Promise.all([
      page.waitForEvent('download'),
      dialog.getByRole('button', { name: 'Download again', exact: true }).click(),
    ])
    const redownloadPath = await redownload.path()

    assert.equal(redownload.suggestedFilename(), 'fanzine-digital.pdf')
    assert.isNotNull(redownloadPath)
    assert.isAbove(statSync(redownloadPath!).size, 1000)

    const pdf = inspectPdf(redownloadPath!)
    assert.equal(pdf.pageCount, 8)
    assert.lengthOf(pdf.pages, 8)
    assert.deepEqual(
      pdf.pages.map((pdfPage) => pdfPage.orientation),
      Array.from({ length: 8 }, () => 'portrait')
    )
    assert.deepEqual(
      pdf.pages.map((pdfPage) => pdfPage.images[0]?.centerHex),
      DIGITAL_PAGE_COLORS.map((entry) => entry.hex)
    )
  })

  test('downloads a 5-spread digital PDF with portrait covers and landscape interior spreads', async ({
    visit,
    route,
    assert,
  }) => {
    const page = await visit(route('localized.editor', { locale: 'en' }))
    await page.setViewportSize({ width: 1440, height: 900 })

    await applyDistinctPageColors(page)
    await page.getByRole('button', { name: 'Review', exact: true }).click()
    await page
      .getByRole('radiogroup', { name: 'Export format', exact: true })
      .getByRole('radio', { name: 'Digital PDF', exact: true })
      .click()

    await page
      .getByRole('group', { name: 'Digital PDF layout', exact: true })
      .getByRole('button', { name: '5 spreads', exact: true })
      .click()

    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: 'Download digital PDF', exact: true }).click(),
    ])
    const downloadPath = await download.path()

    assert.equal(download.suggestedFilename(), 'fanzine-digital-spreads.pdf')
    assert.isNotNull(downloadPath)
    assert.isAbove(statSync(downloadPath!).size, 1000)

    const pdf = inspectPdf(downloadPath!)
    assert.equal(pdf.pageCount, 5)
    assert.lengthOf(pdf.pages, 5)
    assert.deepEqual(
      pdf.pages.map((pdfPage) => pdfPage.orientation),
      ['portrait', 'landscape', 'landscape', 'landscape', 'portrait']
    )

    const expectedSpreads = [
      { widthPt: DIGITAL_PORTRAIT_WIDTH_PT, colors: [DIGITAL_PAGE_COLORS[0].hex] },
      {
        widthPt: DIGITAL_LANDSCAPE_WIDTH_PT,
        colors: [DIGITAL_PAGE_COLORS[1].hex, DIGITAL_PAGE_COLORS[2].hex],
      },
      {
        widthPt: DIGITAL_LANDSCAPE_WIDTH_PT,
        colors: [DIGITAL_PAGE_COLORS[3].hex, DIGITAL_PAGE_COLORS[4].hex],
      },
      {
        widthPt: DIGITAL_LANDSCAPE_WIDTH_PT,
        colors: [DIGITAL_PAGE_COLORS[5].hex, DIGITAL_PAGE_COLORS[6].hex],
      },
      { widthPt: DIGITAL_PORTRAIT_WIDTH_PT, colors: [DIGITAL_PAGE_COLORS[7].hex] },
    ]

    for (const [index, expected] of expectedSpreads.entries()) {
      const pdfPage = pdf.pages[index]
      assert.closeTo(pdfPage.widthPt, expected.widthPt, 0.5)
      assert.closeTo(pdfPage.heightPt, DIGITAL_PAGE_HEIGHT_PT, 0.5)
      assert.lengthOf(pdfPage.images, expected.colors.length)
      assert.closeTo(pdfPage.images[0].xPt, 0, 0.5)
      assert.equal(pdfPage.images[0].centerHex, expected.colors[0])

      if (expected.colors.length === 2) {
        assert.closeTo(pdfPage.images[1].xPt, DIGITAL_PORTRAIT_WIDTH_PT, 0.5)
        assert.equal(pdfPage.images[1].centerHex, expected.colors[1])
      }
    }
  })

  test('opens the digital ready dialog after exporting the 5-spread digital PDF', async ({
    visit,
    route,
  }) => {
    const page = await visit(route('localized.editor', { locale: 'en' }))
    await page.setViewportSize({ width: 1440, height: 900 })

    await page.getByRole('tab', { name: 'Layouts', exact: true }).click()
    await page
      .getByRole('button', { name: 'Add Classic cover to the front cover', exact: true })
      .click()
    await page.getByRole('button', { name: 'Review', exact: true }).click()
    await page
      .getByRole('radiogroup', { name: 'Export format', exact: true })
      .getByRole('radio', { name: 'Digital PDF', exact: true })
      .click()

    await page
      .getByRole('group', { name: 'Digital PDF layout', exact: true })
      .getByRole('button', { name: '5 spreads', exact: true })
      .click()

    await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: 'Download digital PDF', exact: true }).click(),
    ])

    const dialog = page.getByRole('dialog', { name: 'Your digital PDF is ready', exact: true })
    await page.assertVisible(dialog)
    await page.assertVisible(dialog.getByText('fanzine-digital-spreads.pdf', { exact: true }))
    await page.assertVisible(dialog.getByText('Cover, 3 spreads, and back cover', { exact: true }))
  })

  test('keeps the selected digital format and layout after leaving review and resizing across the breakpoint', async ({
    visit,
    route,
    assert,
  }) => {
    const page = await visit(route('localized.editor', { locale: 'en' }))
    await page.setViewportSize({ width: 1440, height: 900 })

    await page.getByRole('button', { name: 'Review', exact: true }).click()
    await page.assertVisible(page.getByTestId('sheet-preview'))

    const digitalOption = page
      .getByRole('radiogroup', { name: 'Export format', exact: true })
      .getByRole('radio', { name: 'Digital PDF', exact: true })
    await digitalOption.click()

    const spreadsButton = page
      .getByRole('group', { name: 'Digital PDF layout', exact: true })
      .getByRole('button', { name: '5 spreads', exact: true })
    await spreadsButton.click()
    assert.equal(await spreadsButton.getAttribute('aria-pressed'), 'true')

    await page.getByRole('button', { name: 'Back to editing', exact: true }).click()
    await page.assertVisible(page.getByRole('heading', { name: 'Front cover', exact: true }))

    await page.getByRole('button', { name: 'Review', exact: true }).click()
    await page.assertVisible(page.getByTestId('reader-preview'))
    assert.isTrue(await digitalOption.isChecked())
    assert.equal(await spreadsButton.getAttribute('aria-pressed'), 'true')

    await page.setViewportSize({ width: 800, height: 900 })
    await page.assertVisible(spreadsButton)
    await page.assertVisible(
      page
        .getByTestId('editor-topbar')
        .getByRole('button', { name: 'Download digital PDF', exact: true })
    )
    await page.assertNotExists(
      page.getByTestId('review-panel').getByRole('button', { name: /Download/i })
    )
    assert.isTrue(await digitalOption.isChecked())
    assert.equal(await spreadsButton.getAttribute('aria-pressed'), 'true')
  })

  test('selects the social carousel format, shows the WYSIWYG social preview, and updates the sidebar CTA to Download ZIP (5 PNG)', async ({
    visit,
    route,
    assert,
  }) => {
    const page = await visit(route('localized.editor', { locale: 'en' }))
    await page.setViewportSize({ width: 1440, height: 900 })

    await page.getByRole('button', { name: 'Review', exact: true }).click()
    await page.assertVisible(page.getByTestId('sheet-preview'))
    await page.assertVisible(page.getByRole('group', { name: 'Print preview', exact: true }))

    const socialOption = page
      .getByRole('radiogroup', { name: 'Export format', exact: true })
      .getByRole('radio', { name: 'Social carousel (ZIP)', exact: true })
    await socialOption.click()

    assert.isTrue(await socialOption.isChecked())
    await page.assertVisible(page.getByTestId('social-preview'))
    await page.assertNotVisible(page.getByTestId('reader-preview'))
    await page.assertNotVisible(page.getByTestId('sheet-preview'))
    await page.assertNotVisible(page.getByRole('group', { name: 'Print preview', exact: true }))
    await page.assertVisible(
      page.getByRole('heading', { name: 'Preview · Social carousel (ZIP)', exact: true })
    )
    await page.assertVisible(
      page.getByText('Slide 1 of 5 · 1080 × 1350 px · Dark backdrop', { exact: true })
    )
    await page.assertVisible(page.getByText('Exact export preview · 4:5', { exact: true }))
    await page.assertVisible(page.getByText('01-cover.png', { exact: true }))
    await page.assertVisible(page.getByText('Reading order is correct', { exact: true }))
    await page.assertNotExists(
      page.getByTestId('editor-topbar').getByRole('button', { name: /Download/i })
    )
    await page.assertVisible(
      page
        .getByTestId('review-panel')
        .getByRole('button', { name: 'Download ZIP (5 PNG)', exact: true })
    )

    await page
      .getByRole('radiogroup', { name: 'Export format', exact: true })
      .getByRole('radio', { name: 'Digital PDF', exact: true })
      .click()
    await page.assertVisible(page.getByTestId('reader-preview'))
    await page.assertNotVisible(page.getByTestId('social-preview'))
    await page.assertNotExists(page.getByRole('group', { name: 'Print preview', exact: true }))
  })

  test('updates social carousel preview ratio, dimensions, and backdrop live', async ({
    visit,
    route,
    assert,
  }) => {
    const page = await visit(route('localized.editor', { locale: 'en' }))
    await page.setViewportSize({ width: 1440, height: 900 })

    await page.getByRole('button', { name: 'Review', exact: true }).click()
    await page
      .getByRole('radiogroup', { name: 'Export format', exact: true })
      .getByRole('radio', { name: 'Social carousel (ZIP)', exact: true })
      .click()

    const slideFrame = page.getByTestId('social-slide-frame')
    assert.equal(await slideFrame.getAttribute('data-aspect'), '4:5')
    assert.equal(await slideFrame.getAttribute('data-backdrop'), 'studio')

    const ratioGroup = page.getByRole('group', { name: 'Slide ratio', exact: true })
    await ratioGroup.getByRole('button', { name: '1:1', exact: true }).click()
    assert.equal(await slideFrame.getAttribute('data-aspect'), '1:1')
    await page.assertVisible(page.getByText('Exact export preview · 1:1', { exact: true }))
    await page.assertVisible(
      page.getByText('Slide 1 of 5 · 1080 × 1080 px · Dark backdrop', { exact: true })
    )

    await ratioGroup.getByRole('button', { name: '9:16', exact: true }).click()
    assert.equal(await slideFrame.getAttribute('data-aspect'), '9:16')
    await page.assertVisible(page.getByText('Exact export preview · 9:16', { exact: true }))
    await page.assertVisible(
      page.getByText('Slide 1 of 5 · 1080 × 1920 px · Dark backdrop', { exact: true })
    )

    const backdropGroup = page.getByRole('group', { name: 'Backdrop', exact: true })
    await backdropGroup.getByRole('button', { name: 'Paper', exact: true }).click()
    assert.equal(await slideFrame.getAttribute('data-backdrop'), 'paper')
    await page.assertVisible(
      page.getByText('Slide 1 of 5 · 1080 × 1920 px · Paper backdrop', { exact: true })
    )

    await backdropGroup.getByRole('button', { name: 'White', exact: true }).click()
    assert.equal(await slideFrame.getAttribute('data-backdrop'), 'white')
    await page.assertVisible(
      page.getByText('Slide 1 of 5 · 1080 × 1920 px · White backdrop', { exact: true })
    )
  })

  test('steps through all five social carousel slides with arrows, pills, and keyboard', async ({
    visit,
    route,
    assert,
  }) => {
    const page = await visit(route('localized.editor', { locale: 'en' }))
    await page.setViewportSize({ width: 1440, height: 900 })

    await page.getByRole('button', { name: 'Review', exact: true }).click()
    await page
      .getByRole('radiogroup', { name: 'Export format', exact: true })
      .getByRole('radio', { name: 'Social carousel (ZIP)', exact: true })
      .click()

    const previousButton = page.getByRole('button', { name: 'Previous slide', exact: true })
    const nextButton = page.getByRole('button', { name: 'Next slide', exact: true })

    await page.assertVisible(page.getByTestId('social-page-front-cover'))
    await page.assertVisible(page.getByText('01-cover.png', { exact: true }))
    await page.assertDisabled(previousButton)
    await page.assertNotDisabled(nextButton)

    await nextButton.click()
    await page.assertVisible(page.getByTestId('social-page-p1'))
    await page.assertVisible(page.getByTestId('social-page-p2'))
    await page.assertVisible(page.getByText('02-spread-1-2.png', { exact: true }))
    await page.assertVisible(
      page.getByText('Slide 2 of 5 · 1080 × 1350 px · Dark backdrop', { exact: true })
    )
    await page.assertNotDisabled(previousButton)

    await nextButton.click()
    await page.assertVisible(page.getByTestId('social-page-p3'))
    await page.assertVisible(page.getByTestId('social-page-p4'))
    await page.assertVisible(page.getByText('03-spread-3-4.png', { exact: true }))

    await nextButton.click()
    await page.assertVisible(page.getByTestId('social-page-p5'))
    await page.assertVisible(page.getByTestId('social-page-p6'))
    await page.assertVisible(page.getByText('04-spread-5-6.png', { exact: true }))

    await nextButton.click()
    await page.assertVisible(page.getByTestId('social-page-back-cover'))
    await page.assertVisible(page.getByText('05-back-cover.png', { exact: true }))
    await page.assertDisabled(nextButton)

    await previousButton.click()
    await page.assertVisible(page.getByText('04-spread-5-6.png', { exact: true }))

    const spreadOneTwoButton = page.getByRole('button', { name: 'Pages 1–2', exact: true })
    await spreadOneTwoButton.click()
    assert.equal(await spreadOneTwoButton.getAttribute('aria-pressed'), 'true')
    await page.assertVisible(page.getByText('02-spread-1-2.png', { exact: true }))

    await page.keyboard.press('ArrowRight')
    await page.assertVisible(page.getByText('03-spread-3-4.png', { exact: true }))

    await page.keyboard.press('ArrowLeft')
    await page.assertVisible(page.getByText('02-spread-1-2.png', { exact: true }))
  })

  test('returns to design mode on the clicked page from social carousel preview', async ({
    visit,
    route,
  }) => {
    const page = await visit(route('localized.editor', { locale: 'en' }))
    await page.setViewportSize({ width: 1440, height: 900 })

    await page.getByRole('button', { name: 'Review', exact: true }).click()
    await page
      .getByRole('radiogroup', { name: 'Export format', exact: true })
      .getByRole('radio', { name: 'Social carousel (ZIP)', exact: true })
      .click()

    await page.getByRole('button', { name: 'Pages 1–2', exact: true }).click()
    await page.getByRole('button', { name: 'Edit page 2', exact: true }).click()

    await page.assertVisible(page.getByRole('heading', { name: 'Page 2', exact: true }))
    await page.assertNotVisible(page.getByTestId('social-preview'))
  })

  test('turns social carousel slides on horizontal swipe without leaving review', async ({
    visit,
    route,
  }) => {
    const page = await visit(route('localized.editor', { locale: 'en' }))
    await page.setViewportSize({ width: 1440, height: 900 })

    await page.getByRole('button', { name: 'Review', exact: true }).click()
    await page
      .getByRole('radiogroup', { name: 'Export format', exact: true })
      .getByRole('radio', { name: 'Social carousel (ZIP)', exact: true })
      .click()

    await page.getByTestId('social-page-front-cover').dragTo(page.getByTestId('page-tile-p1'))

    await page.assertVisible(page.getByTestId('social-preview'))
    await page.assertVisible(page.getByTestId('social-page-p1'))
    await page.assertVisible(page.getByTestId('social-page-p2'))
    await page.assertVisible(page.getByText('02-spread-1-2.png', { exact: true }))
  })

  test('does not turn social carousel slides when dragging across the slide filename', async ({
    visit,
    route,
  }) => {
    const page = await visit(route('localized.editor', { locale: 'en' }))
    await page.setViewportSize({ width: 1440, height: 900 })

    await page.getByRole('button', { name: 'Review', exact: true }).click()
    await page
      .getByRole('radiogroup', { name: 'Export format', exact: true })
      .getByRole('radio', { name: 'Social carousel (ZIP)', exact: true })
      .click()

    await page.getByTestId('social-slide-filename').dragTo(page.getByTestId('page-tile-p1'))

    await page.assertVisible(page.getByTestId('social-page-front-cover'))
    await page.assertVisible(page.getByText('01-cover.png', { exact: true }))
  })

  test('ignores social carousel arrow keys while the carousel ready dialog is open', async ({
    visit,
    route,
  }) => {
    const page = await visit(route('localized.editor', { locale: 'en' }))
    await page.setViewportSize({ width: 1440, height: 900 })

    await page.getByRole('button', { name: 'Text', exact: true }).first().click()
    await page.getByLabel('Edit the zine text', { exact: true }).fill('Cover')
    await page.getByRole('button', { name: 'Review', exact: true }).click()
    await page
      .getByRole('radiogroup', { name: 'Export format', exact: true })
      .getByRole('radio', { name: 'Social carousel (ZIP)', exact: true })
      .click()
    await page.assertVisible(page.getByText('01-cover.png', { exact: true }))

    await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: 'Download ZIP (5 PNG)', exact: true }).click(),
    ])
    const dialog = page.getByRole('dialog', { name: 'Your carousel ZIP is ready', exact: true })
    await page.assertVisible(dialog)

    await page.keyboard.press('ArrowRight')
    await dialog.getByRole('button', { name: 'Close', exact: true }).click()
    await page.assertNotVisible(dialog)
    await page.assertVisible(page.getByText('01-cover.png', { exact: true }))
  })

  test('navigates the social carousel preview on a mobile viewport', async ({ visit, route }) => {
    const page = await visit(route('localized.editor', { locale: 'en' }))
    await page.setViewportSize({ width: 390, height: 844 })

    await page.getByRole('button', { name: 'Review', exact: true }).click()
    await page
      .getByRole('radiogroup', { name: 'Export format', exact: true })
      .getByRole('radio', { name: 'Social carousel (ZIP)', exact: true })
      .click()

    await page.assertVisible(page.getByTestId('social-preview'))
    await page.assertVisible(page.getByText('Exact export preview · 4:5', { exact: true }))
    await page.assertVisible(page.getByText('01-cover.png', { exact: true }))

    await page.assertNotExists(page.getByTestId('page-tile-front-cover'))
    await page.getByRole('button', { name: 'Next slide', exact: true }).click()
    await page.assertVisible(page.getByTestId('social-page-p1'))
    await page.assertVisible(page.getByTestId('social-page-p2'))
    await page.assertVisible(page.getByText('02-spread-1-2.png', { exact: true }))
  })

  test('downloads a 4:5 social carousel ZIP containing 5 valid 1080x1350 PNG slides in reading order', async ({
    visit,
    route,
    assert,
  }) => {
    const page = await visit(route('localized.editor', { locale: 'en' }))
    await page.setViewportSize({ width: 1440, height: 900 })

    await applyDistinctPageColors(page)
    await page.getByRole('button', { name: 'Review', exact: true }).click()
    await page
      .getByRole('radiogroup', { name: 'Export format', exact: true })
      .getByRole('radio', { name: 'Social carousel (ZIP)', exact: true })
      .click()

    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: 'Download ZIP (5 PNG)', exact: true }).click(),
    ])
    const downloadPath = await download.path()

    assert.equal(download.suggestedFilename(), 'fanzine-carousel.zip')
    assert.isNotNull(downloadPath)
    assert.isAbove(statSync(downloadPath!).size, 1000)

    const archive = inspectZipPngArchive(downloadPath!)
    const slideCenters = getCarouselSlidePageCenters('4:5')
    const expectedPageColors = [
      [DIGITAL_PAGE_COLORS[0].hex],
      [DIGITAL_PAGE_COLORS[1].hex, DIGITAL_PAGE_COLORS[2].hex],
      [DIGITAL_PAGE_COLORS[3].hex, DIGITAL_PAGE_COLORS[4].hex],
      [DIGITAL_PAGE_COLORS[5].hex, DIGITAL_PAGE_COLORS[6].hex],
      [DIGITAL_PAGE_COLORS[7].hex],
    ]

    assert.equal(archive.entryCount, 5)
    assert.deepEqual(
      archive.entries.map((entry) => entry.name),
      [
        '01-cover.png',
        '02-spread-1-2.png',
        '03-spread-3-4.png',
        '04-spread-5-6.png',
        '05-back-cover.png',
      ]
    )

    for (const [index, entry] of archive.entries.entries()) {
      assert.isTrue(entry.hasPngSignature)
      assert.isTrue(entry.crcValid)
      assert.equal(entry.width, 1080)
      assert.equal(entry.height, 1350)
      assert.isAbove(entry.size, 1000)
      assert.equal(entry.samplePixel(8, 8), SOCIAL_CAROUSEL_BACKDROP_HEX.studio)
      assert.deepEqual(
        slideCenters[index].map((point) => entry.samplePixel(point.x, point.y)),
        expectedPageColors[index]
      )
    }
  })

  test('downloads a 1:1 social carousel ZIP containing 5 valid 1080x1080 PNG slides', async ({
    visit,
    route,
    assert,
  }) => {
    const page = await visit(route('localized.editor', { locale: 'en' }))
    await page.setViewportSize({ width: 1440, height: 900 })

    await page.getByRole('tab', { name: 'Layouts', exact: true }).click()
    await page
      .getByRole('button', { name: 'Add Classic cover to the front cover', exact: true })
      .click()
    await page.getByRole('button', { name: 'Review', exact: true }).click()
    await page
      .getByRole('radiogroup', { name: 'Export format', exact: true })
      .getByRole('radio', { name: 'Social carousel (ZIP)', exact: true })
      .click()

    await page
      .getByRole('group', { name: 'Slide ratio', exact: true })
      .getByRole('button', { name: '1:1', exact: true })
      .click()

    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: 'Download ZIP (5 PNG)', exact: true }).click(),
    ])
    const downloadPath = await download.path()

    assert.equal(download.suggestedFilename(), 'fanzine-carousel.zip')
    assert.isNotNull(downloadPath)

    const archive = inspectZipPngArchive(downloadPath!)
    assert.equal(archive.entryCount, 5)

    for (const entry of archive.entries) {
      assert.isTrue(entry.hasPngSignature)
      assert.isTrue(entry.crcValid)
      assert.equal(entry.width, 1080)
      assert.equal(entry.height, 1080)
      assert.isAbove(entry.size, 1000)
    }
  })

  test('downloads a 9:16 social carousel ZIP containing 5 valid 1080x1920 PNG slides', async ({
    visit,
    route,
    assert,
  }) => {
    const page = await visit(route('localized.editor', { locale: 'en' }))
    await page.setViewportSize({ width: 1440, height: 900 })

    await page.getByRole('tab', { name: 'Layouts', exact: true }).click()
    await page
      .getByRole('button', { name: 'Add Classic cover to the front cover', exact: true })
      .click()
    await page.getByRole('button', { name: 'Review', exact: true }).click()
    await page
      .getByRole('radiogroup', { name: 'Export format', exact: true })
      .getByRole('radio', { name: 'Social carousel (ZIP)', exact: true })
      .click()

    await page
      .getByRole('group', { name: 'Slide ratio', exact: true })
      .getByRole('button', { name: '9:16', exact: true })
      .click()

    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: 'Download ZIP (5 PNG)', exact: true }).click(),
    ])
    const downloadPath = await download.path()

    assert.equal(download.suggestedFilename(), 'fanzine-carousel.zip')
    assert.isNotNull(downloadPath)

    const archive = inspectZipPngArchive(downloadPath!)
    assert.equal(archive.entryCount, 5)

    for (const entry of archive.entries) {
      assert.isTrue(entry.hasPngSignature)
      assert.isTrue(entry.crcValid)
      assert.equal(entry.width, 1080)
      assert.equal(entry.height, 1920)
      assert.isAbove(entry.size, 1000)
    }
  })

  test('renders the selected paper backdrop color onto exported social carousel slides', async ({
    visit,
    route,
    assert,
  }) => {
    const page = await visit(route('localized.editor', { locale: 'en' }))
    await page.setViewportSize({ width: 1440, height: 900 })

    await page.getByRole('tab', { name: 'Layouts', exact: true }).click()
    await page
      .getByRole('button', { name: 'Add Classic cover to the front cover', exact: true })
      .click()
    await page.getByRole('button', { name: 'Review', exact: true }).click()
    await page
      .getByRole('radiogroup', { name: 'Export format', exact: true })
      .getByRole('radio', { name: 'Social carousel (ZIP)', exact: true })
      .click()

    await page
      .getByRole('group', { name: 'Backdrop', exact: true })
      .getByRole('button', { name: 'Paper', exact: true })
      .click()

    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: 'Download ZIP (5 PNG)', exact: true }).click(),
    ])
    const downloadPath = await download.path()

    assert.equal(download.suggestedFilename(), 'fanzine-carousel.zip')
    assert.isNotNull(downloadPath)

    const archive = inspectZipPngArchive(downloadPath!)
    assert.equal(archive.entryCount, 5)

    for (const entry of archive.entries) {
      assert.equal(entry.samplePixel(8, 8), SOCIAL_CAROUSEL_BACKDROP_HEX.paper)
    }
  })

  test('opens the carousel ready dialog after exporting the social carousel ZIP', async ({
    visit,
    route,
  }) => {
    const page = await visit(route('localized.editor', { locale: 'en' }))
    await page.setViewportSize({ width: 1440, height: 900 })

    await page.getByRole('tab', { name: 'Layouts', exact: true }).click()
    await page
      .getByRole('button', { name: 'Add Classic cover to the front cover', exact: true })
      .click()
    await page.getByRole('button', { name: 'Review', exact: true }).click()
    await page
      .getByRole('radiogroup', { name: 'Export format', exact: true })
      .getByRole('radio', { name: 'Social carousel (ZIP)', exact: true })
      .click()

    await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: 'Download ZIP (5 PNG)', exact: true }).click(),
    ])

    const dialog = page.getByRole('dialog', { name: 'Your carousel ZIP is ready', exact: true })
    await page.assertVisible(dialog)
    await page.assertVisible(dialog.getByText('fanzine-carousel.zip', { exact: true }))
    await page.assertVisible(dialog.getByText('5 PNG slides · 1080 × 1350 px', { exact: true }))
    await page.assertNotVisible(
      dialog.getByText('Fold it lengthwise and cut only the red center line.', { exact: true })
    )
  })

  test('re-downloads the social carousel ZIP with 5 valid PNG slides from the ready dialog', async ({
    visit,
    route,
    assert,
  }) => {
    const page = await visit(route('localized.editor', { locale: 'en' }))
    await page.setViewportSize({ width: 1440, height: 900 })

    await page.getByRole('tab', { name: 'Layouts', exact: true }).click()
    await page
      .getByRole('button', { name: 'Add Classic cover to the front cover', exact: true })
      .click()
    await page.getByRole('button', { name: 'Review', exact: true }).click()
    await page
      .getByRole('radiogroup', { name: 'Export format', exact: true })
      .getByRole('radio', { name: 'Social carousel (ZIP)', exact: true })
      .click()

    await page
      .getByRole('group', { name: 'Slide ratio', exact: true })
      .getByRole('button', { name: '1:1', exact: true })
      .click()

    await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: 'Download ZIP (5 PNG)', exact: true }).click(),
    ])

    const dialog = page.getByRole('dialog', { name: 'Your carousel ZIP is ready', exact: true })
    await page.assertVisible(dialog)

    const [redownload] = await Promise.all([
      page.waitForEvent('download'),
      dialog.getByRole('button', { name: 'Download again', exact: true }).click(),
    ])
    const redownloadPath = await redownload.path()

    assert.equal(redownload.suggestedFilename(), 'fanzine-carousel.zip')
    assert.isNotNull(redownloadPath)

    const archive = inspectZipPngArchive(redownloadPath!)
    assert.equal(archive.entryCount, 5)
    for (const entry of archive.entries) {
      assert.isTrue(entry.hasPngSignature)
      assert.isTrue(entry.crcValid)
      assert.equal(entry.width, 1080)
      assert.equal(entry.height, 1080)
    }
  })

  test('keeps the selected social format, aspect ratio, and backdrop after leaving review and resizing across the breakpoint', async ({
    visit,
    route,
    assert,
  }) => {
    const page = await visit(route('localized.editor', { locale: 'en' }))
    await page.setViewportSize({ width: 1440, height: 900 })

    await page.getByRole('button', { name: 'Review', exact: true }).click()
    await page.assertVisible(page.getByTestId('sheet-preview'))

    const socialOption = page
      .getByRole('radiogroup', { name: 'Export format', exact: true })
      .getByRole('radio', { name: 'Social carousel (ZIP)', exact: true })
    await socialOption.click()

    const squareButton = page
      .getByRole('group', { name: 'Slide ratio', exact: true })
      .getByRole('button', { name: '1:1', exact: true })
    await squareButton.click()

    const paperBackdropButton = page
      .getByRole('group', { name: 'Backdrop', exact: true })
      .getByRole('button', { name: 'Paper', exact: true })
    await paperBackdropButton.click()

    assert.equal(await squareButton.getAttribute('aria-pressed'), 'true')
    assert.equal(await paperBackdropButton.getAttribute('aria-pressed'), 'true')

    await page.getByRole('button', { name: 'Back to editing', exact: true }).click()
    await page.assertVisible(page.getByRole('heading', { name: 'Front cover', exact: true }))

    await page.getByRole('button', { name: 'Review', exact: true }).click()
    await page.assertVisible(page.getByTestId('social-preview'))
    await page.assertVisible(page.getByText('Exact export preview · 1:1', { exact: true }))
    await page.assertVisible(
      page.getByText('Slide 1 of 5 · 1080 × 1080 px · Paper backdrop', { exact: true })
    )
    assert.isTrue(await socialOption.isChecked())
    assert.equal(await squareButton.getAttribute('aria-pressed'), 'true')
    assert.equal(await paperBackdropButton.getAttribute('aria-pressed'), 'true')

    await page.setViewportSize({ width: 800, height: 900 })
    await page.assertVisible(squareButton)
    await page.assertVisible(
      page
        .getByTestId('editor-topbar')
        .getByRole('button', { name: 'Download ZIP (5 PNG)', exact: true })
    )
    await page.assertNotExists(
      page.getByTestId('review-panel').getByRole('button', { name: /Download/i })
    )
    assert.isTrue(await socialOption.isChecked())
    assert.equal(await squareButton.getAttribute('aria-pressed'), 'true')
    assert.equal(await paperBackdropButton.getAttribute('aria-pressed'), 'true')
  })

  test('defaults new text ink to white on a dark page background', async ({
    visit,
    route,
    assert,
  }) => {
    const page = await visit(route('localized.editor', { locale: 'en' }))
    await page.setViewportSize({ width: 1440, height: 900 })

    await page
      .getByRole('radiogroup', { name: 'Page background color', exact: true })
      .getByRole('radio', { name: 'Ink black', exact: true })
      .click({ force: true })

    await page.getByRole('button', { name: 'Text', exact: true }).click()
    await page.keyboard.press('ControlOrMeta+Enter')

    const whiteSwatch = page
      .getByRole('radiogroup', { name: 'Text color', exact: true })
      .getByRole('radio', { name: 'White', exact: true })
    assert.isTrue(await whiteSwatch.isChecked())
  })

  test('applies a page background color and paper texture to all pages', async ({
    visit,
    route,
  }) => {
    const page = await visit(route('localized.editor', { locale: 'en' }))
    await page.setViewportSize({ width: 1440, height: 900 })

    const applyAllButton = page.getByRole('button', { name: 'Apply to all pages', exact: true })
    await page.assertDisabled(applyAllButton)

    await page
      .getByRole('radiogroup', { name: 'Page background color', exact: true })
      .getByRole('radio', { name: 'Ink black', exact: true })
      .click({ force: true })
    await page
      .getByRole('radiogroup', { name: 'Page paper texture', exact: true })
      .getByRole('radio', { name: 'Kraft', exact: true })
      .click({ force: true })

    await page.assertVisible(page.getByTestId('page-tile-front-cover').locator('canvas'))
    await page.assertNotDisabled(applyAllButton)

    await applyAllButton.click()

    await page.assertDisabled(applyAllButton)
    await page.assertVisible(page.getByTestId('page-tile-p1').locator('canvas'))
  })

  test('exports a PDF with styled page backgrounds and textures', async ({
    visit,
    route,
    assert,
  }) => {
    const page = await visit(route('localized.editor', { locale: 'en' }))
    await page.setViewportSize({ width: 1440, height: 900 })

    await page
      .getByRole('radiogroup', { name: 'Page background color', exact: true })
      .getByRole('radio', { name: 'Ink black', exact: true })
      .click({ force: true })
    await page
      .getByRole('radiogroup', { name: 'Page paper texture', exact: true })
      .getByRole('radio', { name: 'Kraft', exact: true })
      .click({ force: true })

    await page.getByRole('button', { name: 'Review', exact: true }).click()
    await page.assertVisible(page.getByTestId('sheet-preview').locator('img'))

    await page.assertVisible(page.getByText('1 of 8 pages have content', { exact: true }))

    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: 'Download A4 PDF', exact: true }).click(),
    ])
    const downloadPath = await download.path()

    assert.equal(download.suggestedFilename(), 'fanzine-a4.pdf')
    assert.isNotNull(downloadPath)
    assert.isAbove(statSync(downloadPath!).size, 1000)
  })

  test('resets page background colors and textures to defaults', async ({
    visit,
    route,
    assert,
  }) => {
    const page = await visit(route('localized.editor', { locale: 'en' }))
    await page.setViewportSize({ width: 1440, height: 900 })

    await page
      .getByRole('radiogroup', { name: 'Page background color', exact: true })
      .getByRole('radio', { name: 'Ink black', exact: true })
      .click({ force: true })
    await page
      .getByRole('radiogroup', { name: 'Page paper texture', exact: true })
      .getByRole('radio', { name: 'Kraft', exact: true })
      .click({ force: true })

    page.once('dialog', (dialog) => dialog.accept())
    await page.getByRole('button', { name: 'Reset zine', exact: true }).click()

    const whitePaperSwatch = page
      .getByRole('radiogroup', { name: 'Page background color', exact: true })
      .getByRole('radio', { name: 'White', exact: true })
    const cleanTextureOption = page
      .getByRole('radiogroup', { name: 'Page paper texture', exact: true })
      .getByRole('radio', { name: 'Clean', exact: true })

    assert.isTrue(await whitePaperSwatch.isChecked())
    assert.isTrue(await cleanTextureOption.isChecked())
    await page.assertDisabled(page.getByRole('button', { name: 'Apply to all pages', exact: true }))
  })

  test('opens mobile menus, preserves drawer on inner Escape, and closes drawer cleanly', async ({
    visit,
    route,
  }) => {
    const page = await visit(route('localized.editor', { locale: 'en' }))
    await page.setViewportSize({ width: 360, height: 700 })

    const shapeTrigger = page.getByRole('button', { name: '+ Shape', exact: true })
    await page.assertVisible(shapeTrigger)
    await shapeTrigger.click()

    const circleItem = page.getByRole('menuitem', { name: 'Circle', exact: true })
    await page.assertVisible(circleItem)
    await circleItem.click()

    await page.assertVisible(page.getByText('Circle', { exact: true }))

    await page.getByRole('button', { name: 'Settings', exact: true }).click()
    const settingsDialog = page.getByRole('dialog', { name: 'Settings', exact: true })
    await page.assertVisible(settingsDialog)

    await settingsDialog.getByRole('button', { name: 'Custom color', exact: true }).first().click()
    const hexInput = settingsDialog.getByLabel('Hex code', { exact: true })
    await page.assertVisible(hexInput)

    await hexInput.press('Escape')
    await page.assertNotVisible(hexInput)
    await page.assertVisible(settingsDialog)

    await page.keyboard.press('Escape')
    await page.assertNotVisible(settingsDialog)

    await page.getByRole('button', { name: 'Delete', exact: true }).click()

    await page.getByRole('button', { name: 'Page layouts', exact: true }).click()
    const layoutsDialog = page.getByRole('dialog', { name: 'Layouts', exact: true })
    await page.assertVisible(layoutsDialog)
    await page.assertVisible(
      layoutsDialog.getByRole('tab', { name: 'Layouts', exact: true, selected: true })
    )

    await page.keyboard.press('Escape')
    await page.assertNotVisible(layoutsDialog)
  })

  test('switches language inside the editor', async ({ visit, route }) => {
    const page = await visit(route('editor'))

    await page.assertTitleContains('Editor de fanzines online gratis — 8 páginas A4 PDF')
    await page.assertVisible(page.getByRole('heading', { name: 'Editor de fanzines', exact: true }))
    await page.getByRole('button', { name: 'Idioma: Español', exact: true }).click()
    await page.getByRole('menuitem', { name: 'English', exact: true }).click()

    await page.assertPath(route('localized.editor', { locale: 'en' }))
    await page.assertTitleContains('Online Zine Editor — Free 8-Page A4 Layout Tool')
    await page.assertVisible(page.getByRole('heading', { name: 'Zine editor', exact: true }))

    await page.getByRole('button', { name: 'Language: English', exact: true }).click()
    await page.getByRole('menuitem', { name: 'Français', exact: true }).click()

    await page.assertPath(route('localized.editor', { locale: 'fr' }))
    await page.assertTitleContains('Éditeur de fanzine en ligne gratuit — PDF A4 8 pages')
    await page.assertVisible(page.getByRole('heading', { name: 'Éditeur de fanzine', exact: true }))

    await page.getByRole('button', { name: 'Langue: Français', exact: true }).click()
    await page.getByRole('menuitem', { name: 'Português (Brasil)', exact: true }).click()

    await page.assertPath(route('localized.editor', { locale: 'pt-br' }))
    await page.assertTitleContains('Editor de fanzine online grátis — 8 páginas A4 PDF')
    await page.assertVisible(page.getByRole('heading', { name: 'Editor de fanzine', exact: true }))
  })

  test('selects an image filter in the image inspector', async ({ visit, route, assert }) => {
    const page = await visit(route('localized.editor', { locale: 'en' }))
    await page.setViewportSize({ width: 1440, height: 900 })
    const fixturePath = app.makePath('tests/fixtures/blue-600x300.png')

    const fileChooserPromise = page.waitForEvent('filechooser')
    await page.getByRole('button', { name: 'Choose photos', exact: true }).click()
    const fileChooser = await fileChooserPromise
    await fileChooser.setFiles(fixturePath)

    await page.assertVisible(
      page.getByTestId('inspector-breadcrumb').getByText('Image', { exact: true })
    )

    const halftoneRadio = page
      .getByRole('radiogroup', { name: 'Image filter', exact: true })
      .getByRole('radio', { name: 'Halftone', exact: true })
    await halftoneRadio.click({ force: true })

    assert.isTrue(await halftoneRadio.isChecked())
  })

  test('shows Risograph ink swatches when the Risograph filter is selected', async ({
    visit,
    route,
    assert,
  }) => {
    const page = await visit(route('localized.editor', { locale: 'en' }))
    await page.setViewportSize({ width: 1440, height: 900 })
    const fixturePath = app.makePath('tests/fixtures/blue-600x300.png')

    const fileChooserPromise = page.waitForEvent('filechooser')
    await page.getByRole('button', { name: 'Choose photos', exact: true }).click()
    const fileChooser = await fileChooserPromise
    await fileChooser.setFiles(fixturePath)

    await page
      .getByRole('radiogroup', { name: 'Image filter', exact: true })
      .getByRole('radio', { name: 'Risograph', exact: true })
      .click({ force: true })

    const risoBlueRadio = page
      .getByRole('radiogroup', { name: 'Risograph ink color', exact: true })
      .getByRole('radio', { name: 'Riso blue', exact: true })
    await risoBlueRadio.click({ force: true })

    assert.isTrue(await risoBlueRadio.isChecked())
  })

  test('exports a PDF with a filtered image', async ({ visit, route, assert }) => {
    const page = await visit(route('localized.editor', { locale: 'en' }))
    await page.setViewportSize({ width: 1440, height: 900 })
    const fixturePath = app.makePath('tests/fixtures/blue-600x300.png')

    const fileChooserPromise = page.waitForEvent('filechooser')
    await page.getByRole('button', { name: 'Choose photos', exact: true }).click()
    const fileChooser = await fileChooserPromise
    await fileChooser.setFiles(fixturePath)

    await page
      .getByRole('radiogroup', { name: 'Image filter', exact: true })
      .getByRole('radio', { name: 'Risograph', exact: true })
      .click({ force: true })

    await page.getByRole('button', { name: 'Review', exact: true }).click()
    await page.assertVisible(page.getByTestId('sheet-preview').locator('img'))

    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: 'Download A4 PDF', exact: true }).click(),
    ])
    const downloadPath = await download.path()

    assert.equal(download.suggestedFilename(), 'fanzine-a4.pdf')
    assert.isNotNull(downloadPath)
    assert.isAbove(statSync(downloadPath!).size, 1000)
  })

  test('fills a rectangle with an image from the inspector and applies a filter', async ({
    visit,
    route,
    assert,
  }) => {
    const page = await visit(route('localized.editor', { locale: 'en' }))
    await page.setViewportSize({ width: 1440, height: 900 })
    const fixturePath = app.makePath('tests/fixtures/blue-600x300.png')

    await page.getByRole('button', { name: 'Shape', exact: true }).click()
    await page.getByRole('menuitem', { name: 'Rectangle', exact: true }).click()
    await page.assertVisible(
      page.getByTestId('inspector-breadcrumb').getByText('Rectangle', { exact: true })
    )

    const fileChooserPromise = page.waitForEvent('filechooser')
    await page.getByRole('button', { name: 'Fill with image', exact: true }).click()
    const fileChooser = await fileChooserPromise
    await fileChooser.setFiles(fixturePath)

    await page.assertVisible(page.getByText('blue-600x300.png', { exact: true }))
    await page.assertVisible(page.getByRole('button', { name: 'Replace image', exact: true }))

    const risographRadio = page
      .getByRole('radiogroup', { name: 'Image filter', exact: true })
      .getByRole('radio', { name: 'Risograph', exact: true })
    await risographRadio.click({ force: true })
    assert.isTrue(await risographRadio.isChecked())

    const risoBlueRadio = page
      .getByRole('radiogroup', { name: 'Risograph ink color', exact: true })
      .getByRole('radio', { name: 'Riso blue', exact: true })
    await risoBlueRadio.click({ force: true })
    assert.isTrue(await risoBlueRadio.isChecked())
  })

  test('fills a circle with an image, allows removing its border, and restores a border when the image is removed', async ({
    visit,
    route,
    assert,
  }) => {
    const page = await visit(route('localized.editor', { locale: 'en' }))
    await page.setViewportSize({ width: 1440, height: 900 })
    const fixturePath = app.makePath('tests/fixtures/blue-600x300.png')

    await page.getByRole('button', { name: 'Shape', exact: true }).click()
    await page.getByRole('menuitem', { name: 'Circle', exact: true }).click()
    await page.assertVisible(
      page.getByTestId('inspector-breadcrumb').getByText('Circle', { exact: true })
    )

    const fileChooserPromise = page.waitForEvent('filechooser')
    await page.getByRole('button', { name: 'Fill with image', exact: true }).click()
    const fileChooser = await fileChooserPromise
    await fileChooser.setFiles(fixturePath)

    await page.assertVisible(page.getByText('blue-600x300.png', { exact: true }))

    const noBorderRadio = page
      .getByRole('radiogroup', { name: 'Border color', exact: true })
      .getByRole('radio', { name: 'No border', exact: true })
    assert.isFalse(await noBorderRadio.isDisabled())
    await noBorderRadio.click({ force: true })
    assert.isTrue(await noBorderRadio.isChecked())

    await page.getByRole('button', { name: 'Remove image', exact: true }).click()
    await page.assertVisible(page.getByRole('button', { name: 'Fill with image', exact: true }))
    assert.isFalse(await noBorderRadio.isChecked())
  })

  test('replaces a shape image fill with a solid color fill', async ({ visit, route, assert }) => {
    const page = await visit(route('localized.editor', { locale: 'en' }))
    await page.setViewportSize({ width: 1440, height: 900 })
    const fixturePath = app.makePath('tests/fixtures/blue-600x300.png')

    await page.getByRole('button', { name: 'Shape', exact: true }).click()
    await page.getByRole('menuitem', { name: 'Rectangle', exact: true }).click()

    const fileChooserPromise = page.waitForEvent('filechooser')
    await page.getByRole('button', { name: 'Fill with image', exact: true }).click()
    const fileChooser = await fileChooserPromise
    await fileChooser.setFiles(fixturePath)

    await page.assertVisible(page.getByRole('button', { name: 'Replace image', exact: true }))

    const orangeFillRadio = page
      .getByRole('radiogroup', { name: 'Shape fill', exact: true })
      .getByRole('radio', { name: 'Orange', exact: true })
    await orangeFillRadio.click({ force: true })

    assert.isTrue(await orangeFillRadio.isChecked())
    await page.assertVisible(page.getByRole('button', { name: 'Fill with image', exact: true }))
    await page.assertNotVisible(page.getByRole('radiogroup', { name: 'Image filter', exact: true }))
  })

  test('fills a shape when dropping a single image file onto it on the canvas', async ({
    visit,
    route,
  }) => {
    const page = await visit(route('localized.editor', { locale: 'en' }))
    await page.setViewportSize({ width: 1440, height: 900 })
    const fixturePath = app.makePath('tests/fixtures/blue-600x300.png')
    const fixtureBytes = Array.from(readFileSync(fixturePath))

    await page.getByRole('button', { name: 'Shape', exact: true }).click()
    await page.getByRole('menuitem', { name: 'Rectangle', exact: true }).click()
    await page.assertVisible(
      page.getByTestId('inspector-breadcrumb').getByText('Rectangle', { exact: true })
    )

    // Drop the PNG onto the center of the active page, where the new rectangle sits.
    const activePage = page.getByTestId('active-page')
    const box = await activePage.boundingBox()
    if (!box) throw new Error('Expected active page bounding box')

    const centerX = box.x + box.width / 2
    const centerY = box.y + box.height / 2

    const dataTransfer = await page.evaluateHandle((bytes: number[]) => {
      const BrowserDataTransfer = (
        globalThis as unknown as {
          DataTransfer: new () => { items: { add: (file: File) => void } }
        }
      ).DataTransfer
      const dt = new BrowserDataTransfer()
      const file = new File([new Uint8Array(bytes)], 'blue-600x300.png', { type: 'image/png' })
      dt.items.add(file)
      return dt
    }, fixtureBytes)

    await activePage.dispatchEvent('dragenter', {
      dataTransfer,
      clientX: centerX,
      clientY: centerY,
    })
    await activePage.dispatchEvent('dragover', {
      dataTransfer,
      clientX: centerX,
      clientY: centerY,
    })
    await activePage.dispatchEvent('drop', {
      dataTransfer,
      clientX: centerX,
      clientY: centerY,
    })

    await page.assertVisible(
      page.getByTestId('inspector-breadcrumb').getByText('Rectangle', { exact: true })
    )
    await page.assertVisible(page.getByText('blue-600x300.png', { exact: true }))
    await page.assertVisible(page.getByRole('button', { name: 'Replace image', exact: true }))
  })

  test('exports a PDF containing an image-filled shape', async ({ visit, route, assert }) => {
    const page = await visit(route('localized.editor', { locale: 'en' }))
    await page.setViewportSize({ width: 1440, height: 900 })
    const fixturePath = app.makePath('tests/fixtures/blue-600x300.png')

    await page.getByRole('button', { name: 'Shape', exact: true }).click()
    await page.getByRole('menuitem', { name: 'Circle', exact: true }).click()

    const fileChooserPromise = page.waitForEvent('filechooser')
    await page.getByRole('button', { name: 'Fill with image', exact: true }).click()
    const fileChooser = await fileChooserPromise
    await fileChooser.setFiles(fixturePath)

    await page.assertVisible(page.getByText('blue-600x300.png', { exact: true }))

    await page.getByRole('button', { name: 'Review', exact: true }).click()
    await page
      .getByRole('radiogroup', { name: 'Export format', exact: true })
      .getByRole('radio', { name: 'Digital PDF', exact: true })
      .click()

    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: 'Download digital PDF', exact: true }).click(),
    ])
    const downloadPath = await download.path()

    assert.equal(download.suggestedFilename(), 'fanzine-digital.pdf')
    assert.isNotNull(downloadPath)

    // The centered circle on front-cover carries the solid blue fixture; page 1 stays white.
    const pdf = inspectPdf(downloadPath!)
    assert.equal(pdf.pageCount, 8)
    assert.equal(pdf.pages[0].images[0]?.centerHex, '#2f5bea')
    assert.equal(pdf.pages[1].images[0]?.centerHex, '#ffffff')
  })

  test('opens the templates modal from the empty canvas button and applies a starter', async ({
    visit,
    route,
  }) => {
    const page = await visit(route('localized.editor', { locale: 'en' }))
    await page.setViewportSize({ width: 1440, height: 900 })

    await page.getByRole('button', { name: 'Use a template', exact: true }).click()
    const templatesDialog = page.getByRole('dialog', { name: '8-page starters', exact: true })
    await page.assertVisible(templatesDialog)

    await templatesDialog
      .getByRole('button', { name: 'Start with Mini-comic', exact: true })
      .click()
    await page.assertNotVisible(templatesDialog)
    await page.assertVisible(page.getByText('8 of 8 pages', { exact: true }))
  })

  test('opens the templates modal from the inspector promo card with the live template count', async ({
    visit,
    route,
  }) => {
    const page = await visit(route('localized.editor', { locale: 'en' }))
    await page.setViewportSize({ width: 1440, height: 900 })

    await page.getByRole('button', { name: 'Start blank', exact: true }).click()
    const promoCard = page.getByTestId('inspector-templates-card')
    await page.assertVisible(promoCard)
    await promoCard.getByRole('button', { name: 'Explore 9 templates', exact: true }).click()

    const templatesDialog = page.getByRole('dialog', { name: '8-page starters', exact: true })
    await page.assertVisible(templatesDialog)
    await templatesDialog
      .getByRole('button', { name: 'Start with Photo zine', exact: true })
      .click()

    await page.assertNotVisible(templatesDialog)
    await page.assertVisible(page.getByText('8 of 8 pages', { exact: true }))
  })

  test('shows the 1-2-3 flow steps in design mode and adapts step 3 across review export formats', async ({
    visit,
    route,
    assert,
  }) => {
    const page = await visit(route('localized.editor', { locale: 'en' }))
    await page.setViewportSize({ width: 1440, height: 900 })

    const steps = page.getByTestId('flow-steps')
    await page.assertVisible(steps)
    await page.assertVisible(steps.getByText('Design', { exact: true }))
    await page.assertVisible(steps.getByText('Review', { exact: true }))
    await page.assertVisible(steps.getByText('Export', { exact: true }))
    assert.equal(await steps.locator('li').nth(0).getAttribute('aria-current'), 'step')

    await page.getByRole('button', { name: 'Review', exact: true }).click()
    assert.equal(await steps.locator('li').nth(1).getAttribute('aria-current'), 'step')
    await page.assertVisible(steps.getByText('Print and fold', { exact: true }))

    const formatGroup = page.getByRole('radiogroup', { name: 'Export format', exact: true })
    await formatGroup.getByRole('radio', { name: 'Digital PDF', exact: true }).click()
    await page.assertVisible(steps.getByText('Export PDF', { exact: true }))

    await formatGroup.getByRole('radio', { name: 'Social carousel (ZIP)', exact: true }).click()
    await page.assertVisible(steps.getByText('Export ZIP', { exact: true }))
  })

  test('adds elements from the floating canvas dock and hides the dock while editing text', async ({
    visit,
    route,
  }) => {
    const page = await visit(route('localized.editor', { locale: 'en' }))
    await page.setViewportSize({ width: 1440, height: 900 })

    await page.getByRole('button', { name: 'Start blank', exact: true }).click()
    const dock = page.getByTestId('canvas-add-dock')
    await page.assertVisible(dock)
    await page.assertVisible(dock.getByRole('button', { name: 'Text', exact: true }))
    await page.assertVisible(dock.getByRole('button', { name: 'Image', exact: true }))
    await page.assertVisible(dock.getByRole('button', { name: 'Shape', exact: true }))

    await dock.getByRole('button', { name: 'Text', exact: true }).click()
    const textInput = page.getByLabel('Edit the zine text', { exact: true })
    await page.assertVisible(textInput)
    await page.assertNotVisible(dock)

    await textInput.fill('Dock title')
    await textInput.press('ControlOrMeta+Enter')
    await page.assertVisible(dock)

    await dock.getByRole('button', { name: 'Shape', exact: true }).click()
    await page.getByRole('menuitem', { name: 'Circle', exact: true }).click()
    await page.assertVisible(
      page.getByTestId('inspector-breadcrumb').getByText('Circle', { exact: true })
    )
  })

  test('updates reading spread status dots as pages are selected and filled', async ({
    visit,
    route,
    assert,
  }) => {
    const page = await visit(route('localized.editor', { locale: 'en' }))
    await page.setViewportSize({ width: 1440, height: 900 })

    const coverDot = page.getByTestId('spread-card-front-cover').locator('[data-status]')
    const firstSpreadDot = page.getByTestId('spread-card-p1-p2').locator('[data-status]')

    assert.equal(await coverDot.getAttribute('data-status'), 'active-empty')
    assert.equal(await firstSpreadDot.getAttribute('data-status'), 'empty')

    await page.getByRole('button', { name: 'Text', exact: true }).click()
    const textInput = page.getByLabel('Edit the zine text', { exact: true })
    await page.assertVisible(textInput)
    await textInput.fill('Cover heading')
    await textInput.press('ControlOrMeta+Enter')

    assert.equal(await coverDot.getAttribute('data-status'), 'active-filled')

    await page.getByTestId('page-tile-p1').click()
    assert.equal(await coverDot.getAttribute('data-status'), 'filled')
    assert.equal(await firstSpreadDot.getAttribute('data-status'), 'active-empty')
  })

  test('shows the rotated top row explanation and active page position in sidebar sheet view', async ({
    visit,
    route,
  }) => {
    const page = await visit(route('localized.editor', { locale: 'en' }))
    await page.setViewportSize({ width: 1440, height: 900 })

    await page.getByRole('button', { name: 'Sheet', exact: true }).click()

    const rotationNote = page.getByTestId('sheet-rotation-note')
    await page.assertVisible(rotationNote.getByText('Top row is rotated', { exact: true }))

    const activePosition = page.getByTestId('sheet-active-position')
    await page.assertVisible(activePosition.getByText('Editing · Front cover', { exact: true }))
    await page.assertVisible(activePosition.getByText('Bottom row, center-left', { exact: true }))

    await page.getByRole('button', { name: 'Page 3', exact: true }).click()
    await page.assertVisible(activePosition.getByText('Editing · Page 3', { exact: true }))
    await page.assertVisible(activePosition.getByText('Top row, right', { exact: true }))
  })

  test('filters page layouts by category chip in the inspector Layouts tab', async ({
    visit,
    route,
    assert,
  }) => {
    const page = await visit(route('localized.editor', { locale: 'en' }))
    await page.setViewportSize({ width: 1440, height: 900 })

    await page.getByRole('tab', { name: 'Layouts', exact: true }).click()

    const coversChip = page.getByTestId('layout-category-covers')
    const visualChip = page.getByTestId('layout-category-visual')
    const paperChip = page.getByTestId('layout-category-paper')

    assert.equal(await coversChip.getAttribute('aria-pressed'), 'true')
    await page.assertVisible(
      page.getByRole('button', { name: 'Add Classic cover to the front cover', exact: true })
    )

    await visualChip.click()
    assert.equal(await visualChip.getAttribute('aria-pressed'), 'true')
    await page.assertVisible(
      page.getByRole('button', { name: 'Add Photo & caption to the front cover', exact: true })
    )
    await page.assertNotExists(
      page.getByRole('button', { name: 'Add Classic cover to the front cover', exact: true })
    )

    await paperChip.click()
    assert.equal(await paperChip.getAttribute('aria-pressed'), 'true')
    await page.assertVisible(
      page.getByRole('button', { name: 'Add Lined to the front cover', exact: true })
    )
  })

  test('returns to the page panel when clicking the inspector element breadcrumb', async ({
    visit,
    route,
  }) => {
    const page = await visit(route('localized.editor', { locale: 'en' }))
    await page.setViewportSize({ width: 1440, height: 900 })

    await page.getByRole('button', { name: 'Shape', exact: true }).click()
    await page.getByRole('menuitem', { name: 'Rectangle', exact: true }).click()

    const breadcrumb = page.getByTestId('inspector-breadcrumb')
    await page.assertVisible(breadcrumb.getByText('Front cover', { exact: true }))
    await page.assertVisible(breadcrumb.getByText('Rectangle', { exact: true }))

    await breadcrumb.getByRole('button', { name: 'Back to the front cover', exact: true }).click()
    await page.assertNotExists(breadcrumb)
    await page.assertVisible(page.getByRole('tab', { name: 'Page', exact: true }))
    await page.assertVisible(page.getByRole('tab', { name: 'Layouts', exact: true }))
  })

  test('preserves typed text when changing font and color in the focused text-editing inspector', async ({
    visit,
    route,
    assert,
  }) => {
    const page = await visit(route('localized.editor', { locale: 'en' }))
    await page.setViewportSize({ width: 1440, height: 900 })

    await page.getByRole('button', { name: 'Text', exact: true }).click()
    const textInput = page.getByLabel('Edit the zine text', { exact: true })
    await page.assertVisible(textInput)

    const breadcrumb = page.getByTestId('inspector-breadcrumb')
    await page.assertVisible(breadcrumb.getByText('Editing text', { exact: true }))
    await page.assertVisible(page.getByText('Font (26 curated)', { exact: true }))

    await textInput.fill('Zine live draft')

    await page.getByRole('button', { name: /^Font:/ }).click()
    await page.getByRole('option', { name: 'Anton', exact: true }).click()

    await page.assertVisible(textInput)
    await page.assertInputValue(textInput, 'Zine live draft')

    const orangeSwatch = page
      .getByRole('radiogroup', { name: 'Text color', exact: true })
      .getByRole('radio', { name: 'Orange', exact: true })
    await orangeSwatch.click({ force: true })

    await page.assertVisible(textInput)
    await page.assertInputValue(textInput, 'Zine live draft')

    await breadcrumb.getByRole('button', { name: 'Back to the front cover', exact: true }).click()
    await page.assertNotVisible(textInput)
    await page.assertVisible(page.getByText('1 of 8 pages', { exact: true }))

    await page.getByTestId('active-page').dblclick({ position: { x: 180, y: 125 } })
    await page.assertVisible(textInput)
    await page.assertInputValue(textInput, 'Zine live draft')
    await page.assertVisible(page.getByRole('button', { name: 'Font: Anton', exact: true }))
    assert.isTrue(await orangeSwatch.isChecked())
  })

  test('does not delete text on Backspace from inspector controls and reverts draft on Escape', async ({
    visit,
    route,
  }) => {
    const page = await visit(route('localized.editor', { locale: 'en' }))
    await page.setViewportSize({ width: 1440, height: 900 })

    await page.getByRole('button', { name: 'Text', exact: true }).click()
    const textInput = page.getByLabel('Edit the zine text', { exact: true })
    await page.assertVisible(textInput)
    await textInput.fill('Temporary draft')

    await page.getByRole('button', { name: /^Font:/ }).click()
    await page.getByRole('option', { name: 'Anton', exact: true }).click()

    const fontTrigger = page.getByRole('button', { name: 'Font: Anton', exact: true })
    await fontTrigger.press('Backspace')

    await page.assertVisible(textInput)
    await page.assertVisible(page.getByText('1 of 8 pages', { exact: true }))

    await fontTrigger.press('Escape')

    await page.assertNotVisible(textInput)
    await page.assertVisible(
      page.getByTestId('inspector-breadcrumb').getByText('Text', { exact: true })
    )

    await page.getByTestId('active-page').dblclick({ position: { x: 180, y: 125 } })
    await page.assertVisible(textInput)
    await page.assertInputValue(textInput, 'Type here')
  })

  test('navigates inspector Page and Layouts tabs with arrow keys', async ({
    visit,
    route,
    assert,
  }) => {
    const page = await visit(route('localized.editor', { locale: 'en' }))
    await page.setViewportSize({ width: 1440, height: 900 })

    const pageTab = page.getByRole('tab', { name: 'Page', exact: true })
    const layoutsTab = page.getByRole('tab', { name: 'Layouts', exact: true })

    assert.equal(await pageTab.getAttribute('tabindex'), '0')
    assert.equal(await layoutsTab.getAttribute('tabindex'), '-1')

    await pageTab.focus()
    await pageTab.press('ArrowRight')

    assert.equal(await layoutsTab.getAttribute('aria-selected'), 'true')
    assert.equal(await layoutsTab.getAttribute('tabindex'), '0')
    assert.equal(await pageTab.getAttribute('tabindex'), '-1')
    await page.assertVisible(page.getByTestId('layout-category-covers'))

    await layoutsTab.press('ArrowLeft')

    assert.equal(await pageTab.getAttribute('aria-selected'), 'true')
    assert.equal(await pageTab.getAttribute('tabindex'), '0')
    await page.assertVisible(
      page.getByRole('radiogroup', { name: 'Page background color', exact: true })
    )
  })

  test('updates mobile drawer accessible name across tabs and opens templates modal cleanly', async ({
    visit,
    route,
  }) => {
    const page = await visit(route('localized.editor', { locale: 'en' }))
    await page.setViewportSize({ width: 390, height: 844 })

    await page.getByRole('button', { name: 'Page layouts', exact: true }).click()
    await page.assertVisible(page.getByRole('dialog', { name: 'Layouts', exact: true }))

    await page.getByRole('tab', { name: 'Page', exact: true }).click()
    const pageDialog = page.getByRole('dialog', { name: 'Page', exact: true })
    await page.assertVisible(pageDialog)

    await pageDialog.getByRole('button', { name: 'Explore 9 templates', exact: true }).click()
    const templatesDialog = page.getByRole('dialog', { name: '8-page starters', exact: true })
    await page.assertVisible(templatesDialog)

    await page.keyboard.press('Escape')
    await page.assertNotVisible(templatesDialog)
  })

  test('clears sidebar sheet active page highlight in review mode', async ({
    visit,
    route,
    assert,
  }) => {
    const page = await visit(route('localized.editor', { locale: 'en' }))
    await page.setViewportSize({ width: 1440, height: 900 })

    const sidebar = page.getByRole('complementary', { name: 'Zine pages', exact: true })
    await sidebar.getByRole('button', { name: 'Sheet', exact: true }).click()

    const frontCoverSlot = sidebar.getByRole('button', { name: 'Front cover', exact: true })
    assert.equal(await frontCoverSlot.getAttribute('aria-current'), 'page')

    await page
      .getByTestId('editor-topbar')
      .getByRole('button', { name: 'Review', exact: true })
      .click()

    assert.isNull(await frontCoverSlot.getAttribute('aria-current'))
  })
})

test.group('Fanzines templates landing page', () => {
  test('renders CollectionPage and ItemList JSON-LD without FAQPage on {label} templates page')
    .with([
      {
        label: 'Spanish',
        targetRoute: 'templates' as const,
        locale: undefined,
        canonicalUrl: 'https://fanzines.app/templates',
        expectedEditorUrl: 'https://fanzines.app/editor?template=mini-comic',
      },
      {
        label: 'English',
        targetRoute: 'localized.templates' as const,
        locale: 'en' as const,
        canonicalUrl: 'https://fanzines.app/en/templates',
        expectedEditorUrl: 'https://fanzines.app/en/editor?template=mini-comic',
      },
    ])
    .run(
      async (
        { visit, route, assert },
        { targetRoute, locale, canonicalUrl, expectedEditorUrl }
      ) => {
        const target =
          targetRoute === 'templates'
            ? route('templates')
            : route('localized.templates', { locale })
        const page = await visit(target)
        const html = await page.content()
        const canonicalHref = await page.locator('link[rel="canonical"]').getAttribute('href')
        const graphJsonLd = (await page.locator('#fanzines-graph-jsonld').textContent()) ?? ''

        assert.equal(canonicalHref, canonicalUrl)
        assert.include(html, 'hreflang="es"')
        assert.include(html, 'hreflang="en"')
        assert.include(html, 'hreflang="fr"')
        assert.include(html, 'hreflang="pt-BR"')
        assert.include(graphJsonLd, '"@type":"CollectionPage"')
        assert.include(graphJsonLd, '"@type":"ItemList"')
        assert.include(graphJsonLd, '"numberOfItems":9')
        assert.include(graphJsonLd, expectedEditorUrl)
        assert.notInclude(graphJsonLd, '"@type":"FAQPage"')
      }
    )

  test('navigates from the landing page to templates and switches across languages', async ({
    visit,
    route,
  }) => {
    const page = await visit(route('home'))

    await page.getByRole('link', { name: 'Plantillas', exact: true }).first().click()
    await page.assertPath(route('templates'))
    await page.assertTitleContains('Plantillas de fanzine A4 para imprimir (PDF gratis)')
    await page.assertVisible(
      page.getByRole('heading', { name: 'Plantillas de fanzine A4 para imprimir', exact: true })
    )

    await page.getByRole('button', { name: 'Idioma: Español', exact: true }).first().click()
    await page.getByRole('menuitem', { name: 'English', exact: true }).click()
    await page.assertPath(route('localized.templates', { locale: 'en' }))
    await page.assertTitleContains('Free Printable A4 Zine Templates (8-Page PDF)')
    await page.assertVisible(
      page.getByRole('heading', { name: 'Printable A4 Zine Templates', exact: true })
    )

    await page.getByRole('button', { name: 'Language: English', exact: true }).first().click()
    await page.getByRole('menuitem', { name: 'Français', exact: true }).click()
    await page.assertPath(route('localized.templates', { locale: 'fr' }))
    await page.assertTitleContains('Modèles de fanzine A4 à imprimer (PDF gratuit)')
    await page.assertVisible(
      page.getByRole('heading', { name: 'Modèles de fanzine A4 à imprimer', exact: true })
    )

    await page.getByRole('button', { name: 'Langue: Français', exact: true }).first().click()
    await page.getByRole('menuitem', { name: 'Português (Brasil)', exact: true }).click()
    await page.assertPath(route('localized.templates', { locale: 'pt-br' }))
    await page.assertTitleContains('Modelos de fanzine A4 para imprimir (PDF grátis)')
    await page.assertVisible(
      page.getByRole('heading', { name: 'Modelos de fanzine A4 para imprimir', exact: true })
    )
  })

  test('filters templates by category and restores all templates on the templates page', async ({
    visit,
    route,
    assert,
  }) => {
    const page = await visit(route('localized.templates', { locale: 'en' }))
    await page.setViewportSize({ width: 375, height: 667 })
    const featured = page.getByRole('heading', {
      name: 'The homepage zine, ready for you to remix.',
      exact: true,
    })

    await page.assertVisible(page.getByTestId('template-card-blank'))
    await page.assertVisible(page.getByTestId('template-card-photo-zine'))
    await page.assertVisible(page.getByTestId('template-card-mini-comic'))

    const drawingTab = page.getByTestId('filter-tab-drawing')
    await drawingTab.click()

    assert.equal(await drawingTab.getAttribute('aria-pressed'), 'true')
    await page.assertNotExists(featured)
    await page.assertVisible(page.getByTestId('template-card-mini-comic'))
    await page.assertVisible(page.getByTestId('template-card-kids-zine'))
    await page.assertNotExists(page.getByTestId('template-card-photo-zine'))
    await page.assertNotExists(page.getByTestId('template-card-blank'))

    await page.getByTestId('filter-tab-all').click()
    await page.assertVisible(featured)
    await page.assertVisible(page.getByTestId('template-card-blank'))
    await page.assertVisible(page.getByTestId('template-card-photo-zine'))
  })

  test('switches interior page spreads inside a starter template card', async ({
    visit,
    route,
    assert,
  }) => {
    const page = await visit(route('localized.templates', { locale: 'en' }))
    const card = page.getByTestId('template-card-mini-comic')

    const interiorTab = card.getByRole('button', { name: 'Pages 2–3', exact: true })
    await interiorTab.click()

    assert.equal(await interiorTab.getAttribute('aria-pressed'), 'true')
    await page.assertVisible(card.getByText('Page 2', { exact: true }))
    await page.assertVisible(card.getByText('Page 3', { exact: true }))
  })

  test('opens the localized editor with the selected starter template preloaded', async ({
    visit,
    route,
  }) => {
    const page = await visit(route('localized.templates', { locale: 'en' }))
    await page.setViewportSize({ width: 1440, height: 900 })

    await page
      .getByRole('link', { name: 'Use Mini-comic template in the editor', exact: true })
      .click()

    await page.assertPath(route('localized.editor', { locale: 'en' }))
    await page.assertQueryString({ template: 'mini-comic' })
    await page.assertVisible(page.getByText('8 of 8 pages', { exact: true }))
    await page.assertVisible(page.getByText('Starter applied: Mini-comic', { exact: true }))
  })

  test('preloads a new multi-color starter template with image-filled shapes and exports a PDF', async ({
    visit,
    route,
    assert,
  }) => {
    const page = await visit(route('localized.templates', { locale: 'en' }))
    await page.setViewportSize({ width: 1440, height: 900 })

    await page
      .getByRole('link', { name: 'Use Recipe zine template in the editor', exact: true })
      .click()

    await page.assertPath(route('localized.editor', { locale: 'en' }))
    await page.assertQueryString({ template: 'recipe-zine' })
    await page.assertVisible(page.getByText('8 of 8 pages', { exact: true }))
    await page.assertVisible(page.getByText('Starter applied: Recipe zine', { exact: true }))

    await page.getByRole('button', { name: 'Review', exact: true }).click()
    await page.assertVisible(page.getByRole('heading', { name: 'Review', exact: true }))

    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: 'Download A4 PDF', exact: true }).click(),
    ])
    const downloadPath = await download.path()

    assert.isNotNull(downloadPath)
    assert.isAbove(statSync(downloadPath!).size, 5000)
  })

  test('opens the house zine from the /templates featured banner into the editor', async ({
    visit,
    route,
  }) => {
    const page = await visit(route('localized.templates', { locale: 'en' }))
    await page.setViewportSize({ width: 1440, height: 900 })

    await page.getByRole('link', { name: 'Use this template', exact: true }).click()

    await page.assertPath(route('localized.editor', { locale: 'en' }))
    await page.assertQueryString({ template: 'house' })
    await page.assertVisible(page.getByText('8 of 8 pages', { exact: true }))
    await page.assertVisible(
      page.getByText('Starter applied: A zine about making zines', { exact: true })
    )
  })

  test('asks confirmation when opening another template from /templates over existing content', async ({
    visit,
    route,
  }) => {
    const page = await visit(route('localized.templates', { locale: 'en' }))
    await page.setViewportSize({ width: 1440, height: 900 })

    await page
      .getByRole('link', { name: 'Use Mini-comic template in the editor', exact: true })
      .click()
    await page.assertVisible(page.getByText('8 of 8 pages', { exact: true }))

    // Back warns about leaving while the starter images are still being saved.
    await page.assertText(page.getByTestId('local-save-status'), 'Saved in this browser')
    await page.goBack()
    await page.assertPath(route('localized.templates', { locale: 'en' }))

    await page
      .getByRole('link', { name: 'Use Photo zine template in the editor', exact: true })
      .click()
    await page.assertPath(route('localized.editor', { locale: 'en' }))
    await page.assertQueryString({ template: 'photo-zine' })

    const confirmDialog = page.getByRole('dialog', {
      name: 'Replace your zine with Photo zine?',
      exact: true,
    })
    await page.assertVisible(confirmDialog)
  })

  test('downloads a non-empty blank printable A4 folding template PDF', async ({
    visit,
    route,
    assert,
  }) => {
    const page = await visit(route('localized.templates', { locale: 'en' }))

    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: 'Download blank A4 PDF', exact: true }).click(),
    ])
    const downloadPath = await download.path()

    assert.equal(download.suggestedFilename(), 'fanzine-template-a4.pdf')
    assert.isNotNull(downloadPath)
    assert.isAbove(statSync(downloadPath!).size, 1000)
  })

  test('excludes templates.* translations from non-template Inertia responses ({label})')
    .with([
      { label: 'home', target: 'home' as const, locale: undefined },
      { label: 'editor', target: 'editor' as const, locale: undefined },
      { label: 'privacy', target: 'privacy' as const, locale: undefined },
      { label: 'login', target: 'sessions.create' as const, locale: undefined },
      { label: 'English home', target: 'localized.home' as const, locale: 'en' as const },
    ])
    .run(async ({ browserContext, route, assert }, { target, locale }) => {
      const url = target === 'localized.home' ? route(target, { locale }) : route(target)
      const response = await browserContext.request.get(url, {
        headers: {
          'X-Inertia': 'true',
          'X-Inertia-Version': String(app.config.get('inertia.assetsVersion') ?? '1'),
        },
      })

      assert.equal(response.status(), 200)
      const payload = (await response.json()) as {
        props: { translations: Record<string, string> }
      }
      const keys = Object.keys(payload.props.translations)

      assert.include(keys, 'home.nav.templates')
      assert.isFalse(keys.some((key) => key.startsWith('templates.')))
      assert.isFalse(keys.some((key) => key.startsWith('guide.')))
    })

  test('includes guide.* translations only in guide Inertia responses ({label})')
    .with([
      { label: 'Spanish guide', target: 'guide' as const, locale: undefined },
      { label: 'English guide', target: 'localized.guide' as const, locale: 'en' as const },
    ])
    .run(async ({ browserContext, route, assert }, { target, locale }) => {
      const url = target === 'localized.guide' ? route(target, { locale }) : route(target)
      const response = await browserContext.request.get(url, {
        headers: {
          'X-Inertia': 'true',
          'X-Inertia-Version': String(app.config.get('inertia.assetsVersion') ?? '1'),
        },
      })

      assert.equal(response.status(), 200)
      const payload = (await response.json()) as {
        props: { translations: Record<string, string> }
      }
      const keys = Object.keys(payload.props.translations)

      assert.include(keys, 'guide.seo.title')
      assert.isFalse(keys.some((key) => key.startsWith('templates.')))
    })

  test('includes templates.* translations in templates Inertia responses ({label})')
    .with([
      { label: 'Spanish templates', target: 'templates' as const, locale: undefined },
      { label: 'English templates', target: 'localized.templates' as const, locale: 'en' as const },
    ])
    .run(async ({ browserContext, route, assert }, { target, locale }) => {
      const url = target === 'localized.templates' ? route(target, { locale }) : route(target)
      const response = await browserContext.request.get(url, {
        headers: {
          'X-Inertia': 'true',
          'X-Inertia-Version': String(app.config.get('inertia.assetsVersion') ?? '1'),
        },
      })

      assert.equal(response.status(), 200)
      const payload = (await response.json()) as {
        props: { translations: Record<string, string> }
      }
      const keys = Object.keys(payload.props.translations)

      assert.include(keys, 'home.nav.templates')
      assert.isTrue(keys.some((key) => key.startsWith('templates.')))
    })
})
