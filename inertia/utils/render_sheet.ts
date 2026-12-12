import { Group } from 'konva/lib/Group'
import { Layer } from 'konva/lib/Layer'
import { Stage } from 'konva/lib/Stage'
import { Rect } from 'konva/lib/shapes/Rect'
import type { PageId, ZineElement, ZineState } from '~/types/zine'
import {
  A4_H_MM,
  A4_W_MM,
  IMPOSED_PAGE_IDS,
  IMPOSITION_SLOTS,
  PAGE_H,
  PAGE_W,
  MM_PER_UNIT,
  getImposedGroupTransform,
  getSheetEdgeInsets,
} from '~/utils/zine_layout'
import { renderElementsIntoGroup, renderPageBackgroundIntoGroup } from '~/utils/render_zine'
import { ensureZineFontsLoaded } from '~/utils/zine_fonts'

type RenderSheetOptions = {
  safeMargins: boolean
  pxPerMm: number
  pixelRatio?: number
}

export function createOffscreenContainer(width: number, height: number) {
  const container = document.createElement('div')
  container.style.position = 'fixed'
  container.style.left = '-10000px'
  container.style.top = '0'
  container.style.width = `${width}px`
  container.style.height = `${height}px`
  container.style.pointerEvents = 'none'
  document.body.appendChild(container)
  return container
}

function getPageElements(state: ZineState, pageId: PageId): ZineElement[] {
  return state.pageElementIds[pageId]
    .map((id) => state.elements[id])
    .filter((element): element is ZineElement => Boolean(element))
}

async function renderSheetIntoRoot(root: Group, state: ZineState, safeMargins: boolean) {
  root.add(
    new Rect({
      x: 0,
      y: 0,
      width: A4_W_MM,
      height: A4_H_MM,
      fill: '#ffffff',
      listening: false,
    })
  )

  for (const pageId of IMPOSED_PAGE_IDS) {
    const slot = IMPOSITION_SLOTS[pageId]
    const { left, right, bottom } = safeMargins
      ? getSheetEdgeInsets(slot)
      : { left: 0, right: 0, bottom: 0 }
    const pageGroup = new Group({
      ...getImposedGroupTransform(slot),
      scaleX: MM_PER_UNIT,
      scaleY: MM_PER_UNIT,
      clipX: left,
      clipY: 0,
      clipWidth: PAGE_W - left - right,
      clipHeight: PAGE_H - bottom,
      listening: false,
    })

    renderPageBackgroundIntoGroup(pageGroup, state.pageStyles[pageId])

    await renderElementsIntoGroup(pageGroup, getPageElements(state, pageId))
    root.add(pageGroup)
  }
}

export async function renderSheetCanvas(state: ZineState, options: RenderSheetOptions) {
  if (typeof window === 'undefined') return null

  const sheetElements = IMPOSED_PAGE_IDS.flatMap((pageId) => getPageElements(state, pageId))
  await ensureZineFontsLoaded(sheetElements)

  const width = A4_W_MM * options.pxPerMm
  const height = A4_H_MM * options.pxPerMm
  const container = createOffscreenContainer(width, height)
  const stage = new Stage({ container, width, height })

  try {
    const layer = new Layer()
    const root = new Group({
      scaleX: options.pxPerMm,
      scaleY: options.pxPerMm,
    })

    stage.add(layer)
    layer.add(root)
    await renderSheetIntoRoot(root, state, options.safeMargins)
    layer.draw()

    return stage.toCanvas({
      pixelRatio: options.pixelRatio ?? 1,
    })
  } finally {
    stage.destroy()
    container.remove()
  }
}

export async function renderSheetBlob(state: ZineState, options: RenderSheetOptions) {
  const canvas = await renderSheetCanvas(state, options)
  if (!canvas) return null

  return new Promise<Blob | null>((resolve) => {
    canvas.toBlob(resolve, 'image/png')
  })
}
