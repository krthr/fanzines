import {
  canAlignElementHorizontally,
  canAlignElementVertically,
  canFitToPage,
  getAlignedElementX,
  getAlignedElementY,
  getPageFitBounds,
  isElementHorizontallyAligned,
  isElementVerticallyAligned,
  type HorizontalAlignment,
  type VerticalAlignment,
} from '~/utils/zine_layout'
import { useZineStore } from '~/composables/use_zine_store'
import { useZineAnalytics } from '~/composables/use_zine_analytics'

export { canFitToPage, type HorizontalAlignment, type VerticalAlignment }
export type DeleteInputMethod = 'inspector' | 'toolbar' | 'mobile_bar' | 'keyboard'

// Every action on the selected element, shared by the inspector, the floating
// toolbar, the mobile bar and the keyboard.
export function useZineElementActions() {
  const {
    elementCount,
    selectedElement,
    updateElement,
    deleteElement,
    moveElementForward,
    moveElementBackward,
  } = useZineStore()
  const { trackZineEvent } = useZineAnalytics()

  // "Rellenar": the image covers the whole page, and so does paper.
  function coverPage() {
    const element = selectedElement.value
    const bounds = element && getPageFitBounds(element, 'cover')
    if (element && bounds) updateElement(element.id, { ...bounds, rotation: 0 })
  }

  // "Encajar": the whole image fits inside the page; paper, inside the safe margin.
  function containPage() {
    const element = selectedElement.value
    const bounds = element && getPageFitBounds(element, 'contain')
    if (element && bounds) updateElement(element.id, { ...bounds, rotation: 0 })
  }

  function alignHorizontal(alignment: HorizontalAlignment) {
    const element = selectedElement.value
    if (!element || !canAlignElementHorizontally(element)) return

    updateElement(element.id, { x: getAlignedElementX(element, alignment) })
  }

  function alignVertical(alignment: VerticalAlignment) {
    const element = selectedElement.value
    if (!element || !canAlignElementVertically(element)) return

    updateElement(element.id, { y: getAlignedElementY(element, alignment) })
  }

  function canAlignHorizontal() {
    const element = selectedElement.value
    return Boolean(element && canAlignElementHorizontally(element))
  }

  function canAlignVertical() {
    const element = selectedElement.value
    return Boolean(element && canAlignElementVertically(element))
  }

  function isHorizontallyAligned(alignment: HorizontalAlignment) {
    const element = selectedElement.value
    return Boolean(element && isElementHorizontallyAligned(element, alignment))
  }

  function isVerticallyAligned(alignment: VerticalAlignment) {
    const element = selectedElement.value
    return Boolean(element && isElementVerticallyAligned(element, alignment))
  }

  function bringForward() {
    if (selectedElement.value) moveElementForward(selectedElement.value.id)
  }

  function sendBackward() {
    if (selectedElement.value) moveElementBackward(selectedElement.value.id)
  }

  function removeSelected(inputMethod: DeleteInputMethod) {
    const element = selectedElement.value
    if (!element) return

    deleteElement(element.id)
    trackZineEvent('zine_element_deleted', {
      page_id: element.pageId,
      element_type: element.type,
      input_method: inputMethod,
      element_count: elementCount.value,
    })
  }

  return {
    coverPage,
    containPage,
    alignHorizontal,
    alignVertical,
    canAlignHorizontal,
    canAlignVertical,
    isHorizontallyAligned,
    isVerticallyAligned,
    bringForward,
    sendBackward,
    removeSelected,
  }
}
