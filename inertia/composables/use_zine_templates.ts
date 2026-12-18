import { ref } from 'vue'
import { isCloudDraft } from '~/composables/use_cloud_zine'
import { useI18n } from '~/composables/use_i18n'
import { usePageLayouts } from '~/composables/use_page_layouts'
import { useReplaceUndo } from '~/composables/use_replace_undo'
import { useZineAnalytics } from '~/composables/use_zine_analytics'
import { useZinePageLabels } from '~/composables/use_zine_page_labels'
import {
  clearActiveReplaceUndo,
  registerZineSessionReset,
  useZineStore,
} from '~/composables/use_zine_store'
import { PAGE_IDS, type PageId, type PageStyle, type ZineElementDraft } from '~/types/zine'
import {
  buildHouseZineCopy,
  createHouseZineDrafts,
  HOUSE_ZINE_TEMPLATE_ID,
} from '~/utils/house_zine_pdf'
import { mapPages } from '~/utils/zine_layout'
import { getTemplatePageStyles, getZineTemplate, type ZineTemplateId } from '~/utils/zine_templates'

export type TemplateInputMethod = 'picker' | 'url_param'
export type StarterTemplateId = ZineTemplateId | typeof HOUSE_ZINE_TEMPLATE_ID

export function resolveStarterTemplateId(id: string | null | undefined): StarterTemplateId | null {
  if (!id) return null
  if (id === HOUSE_ZINE_TEMPLATE_ID) return HOUSE_ZINE_TEMPLATE_ID
  return getZineTemplate(id)?.id ?? null
}

const pendingTemplateId = ref<StarterTemplateId | null>(null)
let pendingTemplateInputMethod: TemplateInputMethod = 'picker'

function cancelPendingTemplate() {
  pendingTemplateId.value = null
  pendingTemplateInputMethod = 'picker'
}

registerZineSessionReset(cancelPendingTemplate)

export function useZineTemplates() {
  const { elementCount, hasDraft, hasPendingImages, captureSnapshot, replaceZine } = useZineStore()
  const { buildLayout, fitTextHeights, refitTextHeightsAfterFontLoad, forgetLayouts } =
    usePageLayouts()
  const { offerUndo } = useReplaceUndo()
  const { t } = useI18n()
  const { pageShortLabel } = useZinePageLabels()
  const { trackZineEvent } = useZineAnalytics()

  const templateName = (id: StarterTemplateId) =>
    id === HOUSE_ZINE_TEMPLATE_ID
      ? t('home.houseZine.p1Title')
      : t(`editor.starters.items.${id}.name`)
  const templateTagline = (id: ZineTemplateId) => t(`editor.starters.items.${id}.tagline`)

  function buildStarterContent(
    id: StarterTemplateId
  ): { pages: Record<PageId, ZineElementDraft[]>; pageStyles: Record<PageId, PageStyle> } | null {
    if (id === HOUSE_ZINE_TEMPLATE_ID) {
      const { pages: rawPages, pageStyles } = createHouseZineDrafts(
        buildHouseZineCopy(t, pageShortLabel)
      )
      return { pages: mapPages((pageId) => fitTextHeights(rawPages[pageId])), pageStyles }
    }

    const template = getZineTemplate(id)
    if (!template) return null
    return {
      pages: mapPages((pageId) => fitTextHeights(buildLayout(template.pages[pageId]))),
      pageStyles: getTemplatePageStyles(template),
    }
  }

  function applyTemplate(id: StarterTemplateId, inputMethod: TemplateInputMethod) {
    const content = buildStarterContent(id)
    if (!content) return

    clearActiveReplaceUndo()
    forgetLayouts()

    const previousSnapshot = isCloudDraft.value ? null : captureSnapshot()
    const { pages, pageStyles } = content
    const elementIds = replaceZine(pages, pageStyles, {
      preserveObjectUrls: Boolean(previousSnapshot),
    })
    refitTextHeightsAfterFontLoad(
      PAGE_IDS.flatMap((pageId) => pages[pageId]),
      elementIds
    )

    trackZineEvent('zine_template_applied', {
      template_id: id,
      input_method: inputMethod,
      element_count: elementCount.value,
    })

    if (!previousSnapshot) return
    offerUndo({
      snapshot: previousSnapshot,
      title: t('editor.starters.applied', { template: templateName(id) }),
      description: t('editor.starters.appliedDescription'),
      onUndo: () =>
        trackZineEvent('zine_template_undone', {
          template_id: id,
          element_count: elementCount.value,
        }),
    })
  }

  function requestTemplate(
    id: StarterTemplateId,
    inputMethod: TemplateInputMethod = 'picker'
  ): boolean {
    if (!resolveStarterTemplateId(id)) return false
    if (!hasDraft.value && !hasPendingImages.value) {
      applyTemplate(id, inputMethod)
      return true
    }
    pendingTemplateId.value = id
    pendingTemplateInputMethod = inputMethod
    return false
  }

  function confirmPendingTemplate() {
    const id = pendingTemplateId.value
    if (!id) return
    const inputMethod = pendingTemplateInputMethod
    cancelPendingTemplate()
    applyTemplate(id, inputMethod)
  }

  return {
    pendingTemplateId,
    templateName,
    templateTagline,
    requestTemplate,
    confirmPendingTemplate,
    cancelPendingTemplate,
    applyTemplate,
  }
}
