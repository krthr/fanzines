import type { Group } from 'konva/lib/Group'
import { Shape } from 'konva/lib/Shape'
import { Image as KonvaImage } from 'konva/lib/shapes/Image'
import { Rect } from 'konva/lib/shapes/Rect'
import { Text as KonvaText } from 'konva/lib/shapes/Text'
import {
  getElementImageSrc,
  type FillableShapeElement,
  type ImageElement,
  type PageStyle,
  type TextElement,
  type ZineElement,
} from '~/types/zine'
import { loadCachedHtmlImage } from '~/utils/zine_image_cache'
import { getFilteredImageSource } from '~/utils/image_filters'
import { ensureZineFontsLoaded, getFontCssStack } from '~/utils/zine_fonts'
import { pageBackgroundRectConfig, pageTextureRectConfig } from '~/utils/page_background'
import {
  circleNodeConfig,
  lineNodeConfig,
  patternNodeConfig,
  rectNodeConfig,
  type ShapeImageSource,
} from '~/utils/zine_shapes'

function createImageNode(element: ImageElement, image: HTMLImageElement) {
  return new KonvaImage({
    image: getFilteredImageSource(image, element.src, element.filter, element.risographColor),
    x: element.x,
    y: element.y,
    width: element.width,
    height: element.height,
    rotation: element.rotation,
    opacity: element.opacity,
    listening: false,
  })
}

function createTextNode(element: TextElement) {
  return new KonvaText({
    x: element.x,
    y: element.y,
    width: element.width,
    height: element.height,
    rotation: element.rotation,
    opacity: element.opacity,
    text: element.text,
    fontFamily: getFontCssStack(element.fontFamily),
    fontSize: element.fontSize,
    fontStyle: element.fontStyle,
    fill: element.fill,
    align: element.align,
    lineHeight: element.lineHeight,
    wrap: 'word',
    listening: false,
  })
}

type TextMeasure = Pick<
  TextElement,
  'text' | 'width' | 'fontFamily' | 'fontSize' | 'fontStyle' | 'lineHeight'
>

// The height a text box needs to draw all its lines. Konva draws only the lines that
// fit the box, adding their heights one by one, so the box gets a unit of slack: at
// exactly the sum, rounding can leave the last line out.
export function fitTextHeight(element: TextMeasure) {
  return Math.ceil(measureTextHeight(element)) + 1
}

// The height a text takes when nothing cuts it short.
function measureTextHeight(element: TextMeasure) {
  const node = new KonvaText({
    text: element.text,
    width: element.width,
    fontFamily: getFontCssStack(element.fontFamily),
    fontSize: element.fontSize,
    fontStyle: element.fontStyle,
    lineHeight: element.lineHeight,
    wrap: 'word',
  })
  const height = node.height()

  node.destroy()
  return height
}

async function loadShapeFillImageSource(
  element: FillableShapeElement
): Promise<ShapeImageSource | undefined> {
  if (!element.fillImage) return undefined

  const image = await loadCachedHtmlImage(element.fillImage.src)
  return getFilteredImageSource(
    image,
    element.fillImage.src,
    element.fillImage.filter,
    element.fillImage.risographColor
  )
}

export async function createElementNode(element: ZineElement) {
  switch (element.type) {
    case 'image':
      return createImageNode(element, await loadCachedHtmlImage(element.src))
    case 'text':
      return createTextNode(element)
    case 'rect':
      return new Shape({
        ...rectNodeConfig(element, await loadShapeFillImageSource(element)),
        listening: false,
      })
    case 'circle':
      return new Shape({
        ...circleNodeConfig(element, await loadShapeFillImageSource(element)),
        listening: false,
      })
    case 'line':
      return new Shape({ ...lineNodeConfig(element), listening: false })
    case 'pattern':
      return new Shape({ ...patternNodeConfig(element), listening: false })
  }
}

export function renderPageBackgroundIntoGroup(group: Group, style?: PageStyle) {
  group.add(new Rect(pageBackgroundRectConfig(style)))

  const textureConfig = pageTextureRectConfig(style)
  if (!textureConfig) return

  group.add(new Rect(textureConfig))
}

// Start all downloads before drawing so slow images do not block later layers or pages.
export async function loadRenderAssets(elements: ZineElement[]) {
  const sources = new Set(elements.map(getElementImageSrc).filter((src) => src !== null))
  await Promise.all([ensureZineFontsLoaded(elements), ...Array.from(sources, loadCachedHtmlImage)])
}

export async function renderElementsIntoGroup(group: Group, elements: ZineElement[]) {
  for (const element of elements) {
    group.add(await createElementNode(element))
  }
}
