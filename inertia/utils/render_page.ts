import { Group } from 'konva/lib/Group'
import { Layer } from 'konva/lib/Layer'
import { Stage } from 'konva/lib/Stage'
import { getElementImageSrc, type PageStyle, type ZineElement } from '~/types/zine'
import { PAGE_H, PAGE_W } from '~/utils/zine_layout'
import { createOffscreenContainer } from '~/utils/render_sheet'
import { renderElementsIntoGroup, renderPageBackgroundIntoGroup } from '~/utils/render_zine'
import { ensureZineFontsLoaded } from '~/utils/zine_fonts'
import { loadCachedHtmlImage } from '~/utils/zine_image_cache'

type RenderPageOptions = {
  // Width of the page in CSS pixels; the height follows the panel ratio.
  width: number
  pixelRatio?: number
  pageStyle?: PageStyle
}

// Renders one page with the same nodes the sheet and the PDF use, so thumbnails
// and the facing page match what gets printed.
export async function renderPageCanvas(elements: ZineElement[], options: RenderPageOptions) {
  if (typeof window === 'undefined') return null

  // Start downloads together. The renderer reuses these images in layer order.
  const sources = new Set(elements.map(getElementImageSrc).filter((src) => src !== null))
  await Promise.all([ensureZineFontsLoaded(elements), ...Array.from(sources, loadCachedHtmlImage)])

  const scale = options.width / PAGE_W
  const width = options.width
  const height = PAGE_H * scale
  const container = createOffscreenContainer(width, height)
  const stage = new Stage({ container, width, height })

  try {
    const layer = new Layer()
    const root = new Group({ scaleX: scale, scaleY: scale })

    stage.add(layer)
    layer.add(root)
    renderPageBackgroundIntoGroup(root, options.pageStyle)

    await renderElementsIntoGroup(root, elements)
    layer.draw()

    return stage.toCanvas({ pixelRatio: options.pixelRatio ?? 1 })
  } finally {
    stage.destroy()
    container.remove()
  }
}
