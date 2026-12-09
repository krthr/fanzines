import { test } from '@japa/runner'
import { DEFAULT_PAGE_STYLE, PAGE_COLOR_OPTIONS, PAGE_TEXTURES } from '../types/zine.js'
import {
  PAPER_COLOR_NAMES,
  clearPageTextureCache,
  getPageTextureCanvas,
  getPageTextureDataUrl,
  isDarkBackgroundColor,
  isDefaultPageStyle,
  pageBackgroundRectConfig,
  pageTextureRectConfig,
  parseHex,
} from '../utils/page_background.js'
import { PAGE_H, PAGE_W } from '../utils/zine_layout.js'
import { loadLocalePageBackground } from './helpers.js'

const LOCALES = loadLocalePageBackground()

function createStubCanvasDocument() {
  const createdCanvases: Array<{
    width: number
    height: number
    imageDataBytes: Uint8ClampedArray | null
    drawCalls: number
    dataUrlCalls: number
  }> = []

  const doc = {
    createElement(tag: string) {
      if (tag !== 'canvas') throw new Error(`Unexpected tag: ${tag}`)

      const record = {
        width: 0,
        height: 0,
        imageDataBytes: null as Uint8ClampedArray | null,
        drawCalls: 0,
        dataUrlCalls: 0,
        toDataURL(mimeType = 'image/png') {
          record.dataUrlCalls += 1
          return `data:${mimeType};base64,stub-${createdCanvases.length}-${record.dataUrlCalls}`
        },
        getContext(kind: string) {
          if (kind !== '2d') return null
          return {
            fillStyle: '',
            strokeStyle: '',
            lineWidth: 1,
            lineCap: 'butt',
            createImageData(w: number, h: number) {
              return { width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }
            },
            putImageData(imageData: { data: Uint8ClampedArray }) {
              record.imageDataBytes = new Uint8ClampedArray(imageData.data)
              record.drawCalls += 1
            },
            beginPath() {},
            arc() {},
            fill() {
              record.drawCalls += 1
            },
            moveTo() {},
            quadraticCurveTo() {},
            stroke() {
              record.drawCalls += 1
            },
          }
        },
      }

      createdCanvases.push(record)
      return record
    },
  }

  return { doc, createdCanvases }
}

test.group('pageBackground', (group) => {
  group.each.teardown(() => {
    clearPageTextureCache()
  })

  test('recognizes default vs customized page styles', ({ assert }) => {
    assert.isTrue(isDefaultPageStyle())
    assert.isTrue(isDefaultPageStyle({ ...DEFAULT_PAGE_STYLE }))
    assert.isTrue(isDefaultPageStyle({ backgroundColor: '#FFFFFF', texture: 'none' }))

    assert.isFalse(isDefaultPageStyle({ backgroundColor: '#f4f0e8', texture: 'none' }))
    assert.isFalse(isDefaultPageStyle({ backgroundColor: '#ffffff', texture: 'paper-grain' }))
    assert.isFalse(isDefaultPageStyle({ backgroundColor: '#141210', texture: 'kraft' }))
  })

  test('parses 3- and 6-digit hex strings', ({ assert }) => {
    assert.equal(parseHex('#ABC'), '#aabbcc')
    assert.equal(parseHex('f09'), '#ff0099')
    assert.equal(parseHex(' #141210 '), '#141210')
    assert.isNull(parseHex('transparent'))
    assert.isNull(parseHex('#12345'))
  })

  test('classifies "{hex}" dark background luminance as {expected}')
    .with([
      { hex: '#ffffff', expected: false },
      { hex: '#f4f0e8', expected: false },
      { hex: '#ebe5d8', expected: false },
      { hex: '#dfcfb8', expected: false },
      { hex: '#e9ff5c', expected: false },
      { hex: '#141210', expected: true },
      { hex: '#000', expected: true },
      { hex: '#fff', expected: false },
      { hex: '#2f5bea', expected: true },
      { hex: '#d25a36', expected: false },
      { hex: 'not-a-color', expected: false },
    ])
    .run(({ assert }, { hex, expected }) => {
      assert.equal(isDarkBackgroundColor(hex), expected)
    })

  test('stays SSR-safe when document is absent for texture "{texture}"')
    .with(PAGE_TEXTURES.map((texture) => ({ texture })))
    .run(({ assert }, { texture }) => {
      assert.isUndefined(globalThis.document)
      assert.isNull(getPageTextureCanvas(texture))
      assert.isNull(getPageTextureDataUrl(texture))
      assert.isNull(pageTextureRectConfig({ backgroundColor: '#f4f0e8', texture }))
    })

  test('draws deterministic tiled canvases, caches per texture, and builds Konva pattern config', ({
    assert,
  }) => {
    const originalDocument = globalThis.document
    const { doc, createdCanvases } = createStubCanvasDocument()

    try {
      Object.defineProperty(globalThis, 'document', {
        value: doc,
        configurable: true,
        writable: true,
      })

      assert.isNull(getPageTextureCanvas('none'))
      assert.isNull(pageTextureRectConfig({ backgroundColor: '#ffffff', texture: 'none' }))

      const drawnTextures = PAGE_TEXTURES.filter((texture) => texture !== 'none')

      for (const texture of drawnTextures) {
        const first = getPageTextureCanvas(texture)
        const second = getPageTextureCanvas(texture)

        assert.isNotNull(first)
        assert.strictEqual(first, second, `${texture}: expected cached canvas instance`)
        assert.equal(first!.width, 256)
        assert.equal(first!.height, 256)

        const config = pageTextureRectConfig({ backgroundColor: '#f4f0e8', texture })
        assert.isNotNull(config)
        assert.equal(config!.width, PAGE_W)
        assert.equal(config!.height, PAGE_H)
        assert.equal(config!.fillPatternRepeat, 'repeat')
        assert.strictEqual(config!.fillPatternImage as unknown, first)
        assert.isFalse(config!.listening)
      }

      assert.equal(createdCanvases.length, drawnTextures.length)
      for (const record of createdCanvases) {
        assert.isNotNull(record.imageDataBytes)
        assert.isTrue(record.imageDataBytes!.some((byte) => byte > 0))
        assert.isAbove(record.drawCalls, 1)
      }

      // Clearing cache redraws the exact same deterministic bytes for the same texture.
      const firstGrainBytes = createdCanvases[0]!.imageDataBytes!
      clearPageTextureCache()
      const regenerated = getPageTextureCanvas('paper-grain')
      assert.isNotNull(regenerated)
      assert.equal(createdCanvases.length, drawnTextures.length + 1)
      assert.deepEqual(createdCanvases[createdCanvases.length - 1]!.imageDataBytes, firstGrainBytes)
    } finally {
      Object.defineProperty(globalThis, 'document', {
        value: originalDocument,
        configurable: true,
        writable: true,
      })
    }
  })

  test('caches PNG data URLs per texture and clears them with clearPageTextureCache', ({
    assert,
  }) => {
    const originalDocument = globalThis.document
    const { doc, createdCanvases } = createStubCanvasDocument()

    try {
      Object.defineProperty(globalThis, 'document', {
        value: doc,
        configurable: true,
        writable: true,
      })

      assert.isNull(getPageTextureDataUrl('none'))

      const firstUrl = getPageTextureDataUrl('paper-grain')
      const secondUrl = getPageTextureDataUrl('paper-grain')

      assert.isString(firstUrl)
      assert.isTrue(firstUrl!.startsWith('data:image/png;base64,'))
      assert.strictEqual(firstUrl, secondUrl)
      assert.equal(createdCanvases.length, 1)
      assert.equal(createdCanvases[0]!.dataUrlCalls, 1)

      clearPageTextureCache()
      const regeneratedUrl = getPageTextureDataUrl('paper-grain')

      assert.isString(regeneratedUrl)
      assert.equal(createdCanvases.length, 2)
      assert.equal(createdCanvases[1]!.dataUrlCalls, 1)
    } finally {
      Object.defineProperty(globalThis, 'document', {
        value: originalDocument,
        configurable: true,
        writable: true,
      })
    }
  })

  test('builds page-unit Konva background rect config with defaults and options', ({ assert }) => {
    const defaultConfig = pageBackgroundRectConfig()
    assert.equal(defaultConfig.x, 0)
    assert.equal(defaultConfig.y, 0)
    assert.equal(defaultConfig.width, PAGE_W)
    assert.equal(defaultConfig.height, PAGE_H)
    assert.equal(defaultConfig.fill, '#ffffff')
    assert.isFalse(defaultConfig.listening)

    const interactiveConfig = pageBackgroundRectConfig(
      { backgroundColor: '#141210', texture: 'kraft' },
      { name: 'page-background', listening: true }
    )
    assert.equal(interactiveConfig.fill, '#141210')
    assert.equal(interactiveConfig.name, 'page-background')
    assert.isTrue(interactiveConfig.listening)
  })

  test('resolves every texture name and paper color name in {localeName}')
    .with(LOCALES)
    .run(({ assert }, { localeName, pageBackground }) => {
      for (const texture of PAGE_TEXTURES) {
        const label = pageBackground.textures[texture]
        assert.isString(label, `${localeName}: missing texture label for "${texture}"`)
        assert.isAbove(label.trim().length, 0)
      }

      for (const color of PAGE_COLOR_OPTIONS) {
        const key = PAPER_COLOR_NAMES[color]
        const label = pageBackground.colors[key]
        assert.isString(label, `${localeName}: missing paper color label for "${color}" (${key})`)
        assert.isAbove(label.trim().length, 0)
      }
    })
})
