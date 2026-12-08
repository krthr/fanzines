import { test } from '@japa/runner'
import { PAGE_IDS, PAGE_TEXTURES } from '../types/zine.js'
import { parseHex } from '../utils/page_background.js'
import { getPageLayout } from '../utils/page_layouts.js'
import { ZINE_TEMPLATES, getTemplatePageStyles, getZineTemplate } from '../utils/zine_templates.js'
import { loadLocaleStarters } from './helpers.js'

const LOCALES = loadLocaleStarters()

test.group('zineTemplates', () => {
  test('registers unique template ids, resolves via getZineTemplate, and maps all 8 pages to valid layouts and page styles', ({
    assert,
  }) => {
    const ids = ZINE_TEMPLATES.map((template) => template.id)
    assert.equal(new Set(ids).size, ZINE_TEMPLATES.length)
    assert.isUndefined(getZineTemplate('does-not-exist'))

    for (const template of ZINE_TEMPLATES) {
      assert.equal(getZineTemplate(template.id), template)
      assert.deepEqual(Object.keys(template.pages).sort(), [...PAGE_IDS].sort())

      const pageStyles = getTemplatePageStyles(template)
      for (const pageId of PAGE_IDS) {
        const layoutId = template.pages[pageId]
        assert.isDefined(
          getPageLayout(layoutId),
          `${template.id}/${pageId}: unknown layout "${layoutId}"`
        )

        const style = pageStyles[pageId]
        assert.isNotNull(
          parseHex(style.backgroundColor),
          `${template.id}/${pageId}: invalid hex "${style.backgroundColor}"`
        )
        assert.include(PAGE_TEXTURES, style.texture)
      }
    }
  })

  test('resolves every template name and tagline in {localeName}')
    .with(LOCALES)
    .run(({ assert }, { localeName, starters }) => {
      const expectedIds = ZINE_TEMPLATES.map((template) => template.id).sort()
      assert.deepEqual(Object.keys(starters.items).sort(), expectedIds)

      for (const template of ZINE_TEMPLATES) {
        const item = starters.items[template.id]
        assert.isString(item?.name, `${localeName}: missing starter name for "${template.id}"`)
        assert.isAbove(item!.name!.trim().length, 0)
        assert.isString(
          item?.tagline,
          `${localeName}: missing starter tagline for "${template.id}"`
        )
        assert.isAbove(item!.tagline!.trim().length, 0)
      }
    })
})
