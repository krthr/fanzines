import { test } from '@japa/runner'
import { PAGE_IDS } from '../types/zine.js'
import {
  getSocialCarouselSlides,
  getSocialSlideSize,
  getSocialSpineWidth,
  SOCIAL_BOOK_APPEARANCES,
  SOCIAL_CAROUSEL_BACKDROPS,
  SOCIAL_CAROUSEL_FILENAME,
  SOCIAL_COVER_EDGE_WIDTH,
} from '../utils/export_social.js'
import { PAGE_H, PAGE_W } from '../utils/zine_layout.js'

test.group('exportSocial', () => {
  test('returns exact Instagram pixel dimensions for 4:5, 1:1, and 9:16 aspects', ({ assert }) => {
    assert.deepEqual(getSocialSlideSize('4:5'), { width: 1080, height: 1350 })
    assert.deepEqual(getSocialSlideSize('1:1'), { width: 1080, height: 1080 })
    assert.deepEqual(getSocialSlideSize('9:16'), { width: 1080, height: 1920 })
    assert.equal(SOCIAL_CAROUSEL_FILENAME, 'fanzine-carousel.zip')
    assert.deepEqual(SOCIAL_CAROUSEL_BACKDROPS, {
      studio: '#100e0d',
      paper: '#ede7da',
      white: '#ffffff',
    })
    assert.equal(SOCIAL_COVER_EDGE_WIDTH, 14)
    assert.equal(getSocialSpineWidth(200), 24)
    assert.equal(getSocialSpineWidth(480), 36)
    assert.deepEqual(Object.keys(SOCIAL_BOOK_APPEARANCES), ['studio', 'paper', 'white'])
  })

  test('plans 5 ordered carousel slides with exact filenames and reading-order pages', ({
    assert,
  }) => {
    const slides = getSocialCarouselSlides('4:5')

    assert.lengthOf(slides, 5)
    assert.deepEqual(
      slides.map((slide) => ({ filename: slide.filename, pageIds: slide.pageIds })),
      [
        { filename: '01-cover.png', pageIds: ['front-cover'] },
        { filename: '02-spread-1-2.png', pageIds: ['p1', 'p2'] },
        { filename: '03-spread-3-4.png', pageIds: ['p3', 'p4'] },
        { filename: '04-spread-5-6.png', pageIds: ['p5', 'p6'] },
        { filename: '05-back-cover.png', pageIds: ['back-cover'] },
      ]
    )
    assert.deepEqual(
      slides.flatMap((slide) => slide.pageIds),
      [...PAGE_IDS]
    )
  })

  test('centers every slide cleanly with breathing room and exact panel ratio ({aspect})')
    .with([
      { aspect: '4:5' as const, expectedWidth: 1080, expectedHeight: 1350 },
      { aspect: '1:1' as const, expectedWidth: 1080, expectedHeight: 1080 },
      { aspect: '9:16' as const, expectedWidth: 1080, expectedHeight: 1920 },
    ])
    .run(({ assert }, { aspect, expectedWidth, expectedHeight }) => {
      const slides = getSocialCarouselSlides(aspect)
      const panelRatio = PAGE_W / PAGE_H

      for (const slide of slides) {
        const totalWidth = slide.pageWidth * slide.pageIds.length
        const minPadX = expectedWidth * 0.08
        const minPadY = expectedHeight * 0.08

        assert.equal(slide.width, expectedWidth)
        assert.equal(slide.height, expectedHeight)
        assert.closeTo(slide.pageWidth / slide.pageHeight, panelRatio, 1e-8)
        assert.closeTo(slide.x, (expectedWidth - totalWidth) / 2, 1e-6)
        assert.closeTo(slide.y, (expectedHeight - slide.pageHeight) / 2, 1e-6)
        assert.isAtLeast(slide.x, minPadX)
        assert.isAtLeast(slide.y, minPadY)
        assert.isAtMost(slide.x + totalWidth, expectedWidth - minPadX)
        assert.isAtMost(slide.y + slide.pageHeight, expectedHeight - minPadY)
      }
    })
})
