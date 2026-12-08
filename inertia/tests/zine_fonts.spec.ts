import { test } from '@japa/runner'
import { FONT_OPTIONS, NO_PAINT, type ZineElementDraft } from '../types/zine.js'
import {
  DEFAULT_TEXT_FONT,
  FONT_CATEGORIES,
  ZINE_FONTS,
  ZINE_FONT_GROUPS,
  ensureFontLoaded,
  ensureZineFontsLoaded,
  formatFontLoadDescriptor,
  getFontCssStack,
  isWebFont,
  resetFontLoadCache,
} from '../utils/zine_fonts.js'
import { loadLocaleFontCategories } from './helpers.js'

const LOCALE_FONT_CATEGORIES = loadLocaleFontCategories()

test.group('zineFonts', (group) => {
  group.each.setup(() => {
    resetFontLoadCache()
    return () => resetFontLoadCache()
  })

  test('provides valid metadata and category grouping for every curated font', ({ assert }) => {
    assert.equal(FONT_OPTIONS.length, 14)
    assert.include(FONT_OPTIONS, DEFAULT_TEXT_FONT)

    for (const family of FONT_OPTIONS) {
      const meta = ZINE_FONTS[family]
      assert.isDefined(meta, `missing metadata for "${family}"`)
      assert.equal(meta.family, family)
      assert.include(FONT_CATEGORIES, meta.category)
      assert.isBoolean(meta.isWebFont)
      assert.isAbove(meta.fallback.trim().length, 0)
      assert.include(getFontCssStack(family), `"${family}"`)
    }

    assert.deepEqual(
      ZINE_FONT_GROUPS.map((fontGroup) => fontGroup.category),
      [...FONT_CATEGORIES]
    )

    const groupedFamilies = ZINE_FONT_GROUPS.flatMap((fontGroup) =>
      fontGroup.fonts.map((font) => font.family)
    )
    assert.deepEqual(groupedFamilies, [...FONT_OPTIONS])
  })

  test('defines non-empty localized font category labels in {localeName}')
    .with(LOCALE_FONT_CATEGORIES)
    .run(({ assert }, { localeName, fontCategories }) => {
      assert.deepEqual(Object.keys(fontCategories).sort(), [...FONT_CATEGORIES].sort())

      for (const category of FONT_CATEGORIES) {
        const label = fontCategories[category]
        assert.isString(label, `${localeName}: missing font category label for "${category}"`)
        assert.isAbove(label.trim().length, 0)
      }
    })

  test('skips loading when document.fonts is unavailable or font is a system font', async ({
    assert,
  }) => {
    const requested: string[] = []
    const fontSet = {
      load: async (descriptor: string) => {
        requested.push(descriptor)
        return [{}]
      },
    }

    await ensureFontLoaded('Anton', 'normal', { fontSet: null })
    await ensureFontLoaded('Anton', 'normal')

    for (const systemFont of ['Impact', 'Georgia', 'Courier New', 'Arial'] as const) {
      assert.isFalse(isWebFont(systemFont))
      await ensureFontLoaded(systemFont, 'bold', { fontSet })
    }

    assert.deepEqual(requested, [])
  })

  test('loads web fonts by style and deduplicates concurrent and repeated calls', async ({
    assert,
  }) => {
    const requested: string[] = []
    const pendingFirstLoad = Promise.withResolvers<ReadonlyArray<unknown>>()

    const fontSet = {
      load: (descriptor: string) => {
        requested.push(descriptor)
        if (descriptor === formatFontLoadDescriptor('Playfair Display', 'italic')) {
          return pendingFirstLoad.promise
        }
        return Promise.resolve([{}])
      },
    }

    const first = ensureFontLoaded('Playfair Display', 'italic', { fontSet })
    const concurrent = ensureFontLoaded('Playfair Display', 'italic', { fontSet })

    assert.equal(requested.length, 1)
    pendingFirstLoad.resolve([{}])
    await Promise.all([first, concurrent])

    await ensureFontLoaded('Playfair Display', 'italic', { fontSet })
    await ensureFontLoaded('Playfair Display', 'bold', { fontSet })

    assert.deepEqual(requested, [
      'italic 400 16px "Playfair Display"',
      '700 16px "Playfair Display"',
    ])
  })

  test('recovers safely from font load rejections and allows retries', async ({ assert }) => {
    let attempts = 0
    const fontSet = {
      load: async () => {
        attempts += 1
        if (attempts === 1) {
          throw new Error('Network error')
        }
        return [{}]
      },
    }

    await ensureFontLoaded('Caveat', 'normal', { fontSet })
    await ensureFontLoaded('Caveat', 'normal', { fontSet })
    await ensureFontLoaded('Caveat', 'normal', { fontSet })

    assert.equal(attempts, 2)
  })

  test('resolves safely when a font load times out and allows a later retry', async ({
    assert,
  }) => {
    let attempts = 0
    const fontSet = {
      load: () => {
        attempts += 1
        if (attempts === 1) {
          return new Promise<ReadonlyArray<unknown>>(() => {})
        }
        return Promise.resolve([{}])
      },
    }

    await ensureFontLoaded('Bangers', 'normal', { fontSet, timeoutMs: 15 })
    await ensureFontLoaded('Bangers', 'normal', { fontSet, timeoutMs: 15 })
    await ensureFontLoaded('Bangers', 'normal', { fontSet, timeoutMs: 15 })

    assert.equal(attempts, 2)
  })

  test('loads only unique web-font faces used by text elements in ensureZineFontsLoaded', async ({
    assert,
  }) => {
    const requested: string[] = []
    const fontSet = {
      load: async (descriptor: string) => {
        requested.push(descriptor)
        return [{}]
      },
    }

    const elements: ZineElementDraft[] = [
      {
        type: 'rect',
        x: 0,
        y: 0,
        width: 100,
        height: 100,
        rotation: 0,
        opacity: 1,
        fill: NO_PAINT,
        stroke: '#0b0a09',
        strokeWidth: 4,
      },
      {
        type: 'text',
        text: 'System font',
        x: 0,
        y: 0,
        width: 200,
        height: 40,
        rotation: 0,
        opacity: 1,
        fontFamily: 'Georgia',
        fontSize: 32,
        fontStyle: 'normal',
        fill: '#0b0a09',
        align: 'left',
        lineHeight: 1.2,
      },
      {
        type: 'text',
        text: 'Display title',
        x: 0,
        y: 0,
        width: 200,
        height: 40,
        rotation: 0,
        opacity: 1,
        fontFamily: 'Anton',
        fontSize: 48,
        fontStyle: 'normal',
        fill: '#0b0a09',
        align: 'center',
        lineHeight: 1.1,
      },
      {
        type: 'text',
        text: 'Duplicate display title',
        x: 0,
        y: 50,
        width: 200,
        height: 40,
        rotation: 0,
        opacity: 1,
        fontFamily: 'Anton',
        fontSize: 36,
        fontStyle: 'normal',
        fill: '#0b0a09',
        align: 'center',
        lineHeight: 1.1,
      },
      {
        type: 'text',
        text: 'Bold mono note',
        x: 0,
        y: 100,
        width: 200,
        height: 40,
        rotation: 0,
        opacity: 1,
        fontFamily: 'IBM Plex Mono',
        fontSize: 24,
        fontStyle: 'bold',
        fill: '#0b0a09',
        align: 'left',
        lineHeight: 1.3,
      },
    ]

    await ensureZineFontsLoaded(elements, { fontSet })

    assert.deepEqual(requested, ['400 16px "Anton"', '700 16px "IBM Plex Mono"'])
  })
})
