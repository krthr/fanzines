import { test } from '@japa/runner'
import { urlFor } from '@adonisjs/core/services/url_builder'
import env from '#start/env'
import billingConfig from '#config/billing'
import { LOCALES } from '#values/locales'
import { useTestProPricing } from '#tests/helpers/entitlement_fixtures'

const origin = `http://${env.get('HOST')}:${env.get('PORT')}`
const repository = 'https://github.com/krthr/fanzines.app'

test.group('Public discovery', () => {
  test('serves the same cacheable Markdown pricing catalog in every country', async ({
    assert,
  }) => {
    const path = urlFor('show_pricing')
    assert.equal(path, '/pricing.md')
    const response = await fetch(origin + path, { headers: { 'cf-ipcountry': 'BR' } })
    assert.equal(response.status, 200)
    assert.equal(response.headers.get('content-type'), 'text/markdown; charset=utf-8')
    assert.include(response.headers.get('cache-control') ?? '', 'public, max-age=')
    assert.isFalse(response.headers.has('set-cookie'))
    const text = await response.text()
    const defaultResponse = await fetch(origin + path)
    assert.equal(text, await defaultResponse.text())
    assert.include(text, '10 cloud zines')
    assert.include(text, '50 MB')
    assert.include(text, '200 cloud zines')
    assert.include(text, '1 GB')
    assert.include(text, 'Zero Lock-In')
    assert.include(text, '| Default | USD | 9.99 | 29.99 |')
    assert.include(
      text,
      '| AR, BO, CL, CR, DO, EC, GT, HN, NI, PA, PE, PY, SV, UY, VE | USD | 3.99 | 11.99 |'
    )
    assert.include(text, '| GB | GBP | 8.99 | 24.99 |')
    assert.include(text, '| IN | INR | 399.00 | 1199.00 |')
    assert.include(text, '| MX | MXN | 99.00 | 299.00 |')
    assert.include(text, 'PT, SI, SK | EUR | 9.99 | 29.99 |')
    assert.include(text, '| BR | BRL | 24.90 | 74.90 |')
    assert.include(text, '| CO | COP | 19900.00 | 59900.00 |')
  })

  test('uses the live catalog and respects zero-decimal currencies', async ({
    assert,
    cleanup,
  }) => {
    cleanup(useTestProPricing())
    const response = await fetch(origin + urlFor('show_pricing'))
    assert.include(await response.text(), '| JP | JPY | 1100 | 3300 |')
  })

  test('keeps the free editor available if pricing cannot be loaded', async ({
    assert,
    cleanup,
  }) => {
    const original = billingConfig.pricingFile
    cleanup(() => {
      billingConfig.pricingFile = original
    })
    billingConfig.pricingFile = new URL('../fixtures/missing-prices.json', import.meta.url)
    const response = await fetch(origin + urlFor('editor'))
    assert.equal(response.status, 200)
    const html = await response.text()
    const app = JSON.parse(html.match(/id="fanzines-jsonld"[^>]*>(.*?)<\/script>/s)![1])
    assert.isTrue(app.isAccessibleForFree)
    assert.notProperty(app, 'offers')
  })

  for (const locale of LOCALES) {
    const prefix = locale.isDefault ? '' : `/${locale.code}`
    test(`links the localized comparison and exposes both products in ${locale.code}`, async ({
      assert,
    }) => {
      const path = `${prefix}/electric-zine-maker-alternative`
      const response = await fetch(origin + path)
      assert.equal(response.status, 200)
      const html = await response.text()
      assert.include(html, `rel="canonical" href="https://fanzines.app${path}"`)
      assert.include(html, '<table')
      for (const alternate of LOCALES) {
        const segment = alternate.isDefault ? '' : '/' + alternate.code
        assert.include(
          html,
          `hreflang="${alternate.language}" href="https://fanzines.app${segment}/electric-zine-maker-alternative"`
        )
      }
      assert.include(html, 'https://alienmelon.itch.io/electric-zine-maker')
      assert.include(html, `href="${prefix}/editor"`)
      assert.notInclude(html, '>comparison.')
      const graph = JSON.parse(html.match(/id="fanzines-graph-jsonld"[^>]*>(.*?)<\/script>/s)![1])
      const page = graph['@graph'].find((node: { '@type': string }) => node['@type'] === 'WebPage')
      assert.equal(page.url, 'https://fanzines.app' + path)
      assert.equal(page.inLanguage, locale.language)
      assert.equal(page.about[1].name, 'Electric Zine Maker')
    })

    for (const pro of [false, true]) {
      const path = pro ? prefix + '/pro' : prefix || '/'
      test(`matches visible FAQs and prices on ${path}`, async ({ assert }) => {
        const response = await fetch(origin + path, { headers: { 'cf-ipcountry': 'BR' } })
        assert.equal(response.status, 200)
        const html = await response.text()
        assert.include(html, 'href="/.well-known/agent-card.json"')
        assert.include(html, `href="${prefix}/electric-zine-maker-alternative"`)
        if (pro) assert.include(html, 'type="text/markdown" href="/pricing.md"')
        const app = JSON.parse(html.match(/id="fanzines-jsonld"[^>]*>(.*?)<\/script>/s)![1])
        assert.equal(app.isBasedOn.codeRepository, repository)
        assert.include(app.publisher.sameAs, repository)
        assert.deepEqual(
          app.offers.map((offer: { price: string }) => offer.price),
          pro ? ['0', '24.90', '74.90'] : ['0', '9.99', '29.99']
        )
        assert.equal(app.offers[1].priceCurrency, pro ? 'BRL' : 'USD')
        assert.equal(app.offers[1].priceSpecification.billingDuration, 'P1Y')
        assert.equal(app.offers[1].url, `https://fanzines.app${prefix}/pro`)
        const graph = JSON.parse(html.match(/id="fanzines-graph-jsonld"[^>]*>(.*?)<\/script>/s)![1])
        const faq = graph['@graph'].find((node: { '@type': string }) => node['@type'] === 'FAQPage')
        assert.lengthOf(faq.mainEntity, pro ? 5 : 8)
        const main = html
          .match(/<main[^>]*>(.*?)<\/main>/s)![1]
          .replace(/<[^>]*>/g, '')
          .replaceAll('&#39;', "'")
          .replaceAll('&amp;', '&')
          .replaceAll('&quot;', '"')
        for (const item of faq.mainEntity) {
          assert.include(main, item.name)
          assert.include(main, item.acceptedAnswer.text)
        }
      })
    }

    test(`dates the guide and attributes folding instructions in ${locale.code}`, async ({
      assert,
    }) => {
      const response = await fetch(origin + prefix + '/guide')
      const html = await response.text()
      const graph = JSON.parse(html.match(/id="fanzines-graph-jsonld"[^>]*>(.*?)<\/script>/s)![1])
      const article = graph['@graph'].find(
        (node: { '@type': string }) => node['@type'] === 'Article'
      )
      const howTo = graph['@graph'].find((node: { '@type': string }) => node['@type'] === 'HowTo')
      assert.equal(article.datePublished, '2026-12-11')
      assert.isAtLeast(Date.parse(article.dateModified), Date.parse(article.datePublished))
      assert.include(howTo.step[0].text, 'Fanzines')
    })
  }
})
