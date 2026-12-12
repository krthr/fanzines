import { test } from '@japa/runner'
import { DEFAULT_PAGE_STYLE, PAGE_IDS, PAGE_TEXTURES, type PageId } from '../types/zine.js'
import { parseHex } from '../utils/page_background.js'
import { getPageLayout } from '../utils/page_layouts.js'
import {
  ZINE_TEMPLATES,
  createBlankTemplateState,
  getTemplatePageStyles,
  getZineTemplate,
} from '../utils/zine_templates.js'
import { loadLocaleStarters, loadLocaleTemplatesPage } from './helpers.js'

const LOCALES = loadLocaleStarters()
const TEMPLATE_PAGE_LOCALES = loadLocaleTemplatesPage()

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
    const recipe = getZineTemplate('recipe-zine')
    assert.isDefined(recipe)
    const recipeStyles = getTemplatePageStyles(recipe!)
    assert.equal(recipeStyles['front-cover'].backgroundColor, '#d25a36')
    assert.equal(recipeStyles.p1.backgroundColor, '#f4f0e8')
    assert.equal(recipeStyles['back-cover'].backgroundColor, '#1d3f36')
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

  test('resolves templates page copy and printable PDF filename in {localeName}')
    .with(TEMPLATE_PAGE_LOCALES)
    .run(({ assert }, { localeName, templatesPage }) => {
      const expectedIds = ZINE_TEMPLATES.map((template) => template.id).sort()
      assert.deepEqual(Object.keys(templatesPage.items).sort(), expectedIds)

      for (const template of ZINE_TEMPLATES) {
        const item = templatesPage.items[template.id]
        assert.isString(
          item?.description,
          `${localeName}: missing templates page description for "${template.id}"`
        )
        assert.isAbove(item!.description!.trim().length, 0)
        assert.isString(
          item?.bestFor,
          `${localeName}: missing templates page bestFor for "${template.id}"`
        )
        assert.isAbove(item!.bestFor!.trim().length, 0)
      }

      assert.isString(templatesPage.printable?.pdfFilename)
      assert.isTrue(templatesPage.printable!.pdfFilename!.endsWith('.pdf'))
      assert.isString(templatesPage.printable?.pdfPanelHint)
      assert.isAbove(templatesPage.printable!.pdfPanelHint!.trim().length, 0)
    })

  test('builds a blank printable A4 template state with guides and labels on all 8 pages', ({
    assert,
  }) => {
    const labels: Record<PageId, string> = {
      'front-cover': 'Front cover',
      'p1': 'Page 1',
      'p2': 'Page 2',
      'p3': 'Page 3',
      'p4': 'Page 4',
      'p5': 'Page 5',
      'p6': 'Page 6',
      'back-cover': 'Back cover',
    }

    const state = createBlankTemplateState({
      labels,
      topHint: '↑ top of page',
    })

    assert.isTrue(state.exportGuides)
    assert.isFalse(state.exportSafeMargins)

    for (const pageId of PAGE_IDS) {
      assert.deepEqual(state.pageStyles[pageId], DEFAULT_PAGE_STYLE)

      const pageElements = state.pageElementIds[pageId].map((id) => state.elements[id])
      assert.equal(pageElements.length, 3)

      const textValues = pageElements
        .filter((element) => element.type === 'text')
        .map((element) => element.text)

      assert.include(textValues, '↑ top of page')
      assert.include(textValues, labels[pageId])
    }
  })
})
