import { ref } from 'vue'
import { useI18n } from '~/composables/use_i18n'
import { usePageLayouts } from '~/composables/use_page_layouts'
import { useZineAnalytics } from '~/composables/use_zine_analytics'
import { useZinePageLabels } from '~/composables/use_zine_page_labels'
import {
  clearActiveReplaceUndo,
  setActiveReplaceUndoCleanup,
  useZineStore,
  type ZineSnapshot,
} from '~/composables/use_zine_store'
import { useZineToast } from '~/composables/use_zine_toast'
import { PAGE_IDS, type PageId, type PageStyle, type ZineElementDraft } from '~/types/zine'
import {
  buildHouseZineCopy,
  createHouseZineDrafts,
  HOUSE_ZINE_TEMPLATE_ID,
} from '~/utils/house_zine_pdf'
import { getTemplatePageStyles, getZineTemplate, type ZineTemplateId } from '~/utils/zine_templates'

export type TemplateInputMethod = 'picker' | 'url_param'
export type StarterTemplateId = ZineTemplateId | typeof HOUSE_ZINE_TEMPLATE_ID

export function resolveStarterTemplateId(id: string | null | undefined): StarterTemplateId | null {
  if (!id) return null
  if (id === HOUSE_ZINE_TEMPLATE_ID) return HOUSE_ZINE_TEMPLATE_ID
  return getZineTemplate(id)?.id ?? null
}

type TemplateUndoEntry = {
  templateId: StarterTemplateId
  snapshot: ZineSnapshot
  toastId: number
}

const UNDO_TOAST_DURATION_MS = 8000

const pendingTemplateId = ref<StarterTemplateId | null>(null)
let pendingTemplateInputMethod: TemplateInputMethod = 'picker'
let activeUndo: TemplateUndoEntry | null = null

export function useZineTemplates() {
  const {
    elementCount,
    hasContent,
    captureSnapshot,
    replaceZine,
    restoreSnapshot,
    revokeSnapshotObjectUrls,
  } = useZineStore()
  const { buildLayout, fitTextHeights, refitTextHeightsAfterFontLoad, forgetLayouts } =
    usePageLayouts()
  const { t } = useI18n()
  const { pageShortLabel } = useZinePageLabels()
  const toast = useZineToast()
  const { trackZineEvent } = useZineAnalytics()

  function templateName(id: StarterTemplateId) {
    if (id === HOUSE_ZINE_TEMPLATE_ID) {
      return t('home.houseZine.p1Title')
    }

    return t(`editor.starters.items.${id}.name`)
  }

  function templateTagline(id: ZineTemplateId) {
    return t(`editor.starters.items.${id}.tagline`)
  }

  function forgetTemplateUndo() {
    if (!activeUndo) return

    const entry = activeUndo
    activeUndo = null
    toast.remove(entry.toastId)
    revokeSnapshotObjectUrls(entry.snapshot)
  }

  function undoTemplate(entry: TemplateUndoEntry) {
    if (activeUndo !== entry) return

    activeUndo = null
    setActiveReplaceUndoCleanup(null)
    restoreSnapshot(entry.snapshot)
    forgetLayouts()
    trackZineEvent('zine_template_undone', {
      template_id: entry.templateId,
      element_count: elementCount.value,
    })
  }

  function buildStarterContent(
    id: StarterTemplateId
  ): { pages: Record<PageId, ZineElementDraft[]>; pageStyles: Record<PageId, PageStyle> } | null {
    if (id === HOUSE_ZINE_TEMPLATE_ID) {
      const { pages: rawPages, pageStyles } = createHouseZineDrafts(
        buildHouseZineCopy(t, pageShortLabel)
      )
      const pages = PAGE_IDS.reduce(
        (acc, pageId) => {
          acc[pageId] = fitTextHeights(rawPages[pageId])
          return acc
        },
        {} as Record<PageId, ZineElementDraft[]>
      )
      return { pages, pageStyles }
    }

    const template = getZineTemplate(id)
    if (!template) return null

    const pages = PAGE_IDS.reduce(
      (acc, pageId) => {
        acc[pageId] = fitTextHeights(buildLayout(template.pages[pageId]))
        return acc
      },
      {} as Record<PageId, ZineElementDraft[]>
    )

    return { pages, pageStyles: getTemplatePageStyles(template) }
  }

  function applyTemplate(id: StarterTemplateId, inputMethod: TemplateInputMethod) {
    const content = buildStarterContent(id)
    if (!content) return

    clearActiveReplaceUndo()
    forgetLayouts()

    const previousSnapshot = captureSnapshot()
    const { pages, pageStyles } = content
    const elementIds = replaceZine(pages, pageStyles, { preserveObjectUrls: true })
    const allDrafts = PAGE_IDS.flatMap((pageId) => pages[pageId])

    refitTextHeightsAfterFontLoad(allDrafts, elementIds)

    trackZineEvent('zine_template_applied', {
      template_id: id,
      input_method: inputMethod,
      element_count: elementCount.value,
    })

    const entry: TemplateUndoEntry = {
      templateId: id,
      snapshot: previousSnapshot,
      toastId: 0,
    }

    entry.toastId = toast.add({
      title: t('editor.starters.applied', { template: templateName(id) }),
      description: t('editor.starters.appliedDescription'),
      duration: UNDO_TOAST_DURATION_MS,
      actions: [
        {
          label: t('editor.starters.undo'),
          icon: 'i-lucide-undo-2',
          onClick: () => undoTemplate(entry),
        },
      ],
      onDismiss: () => {
        if (activeUndo !== entry) return

        activeUndo = null
        setActiveReplaceUndoCleanup(null)
        revokeSnapshotObjectUrls(entry.snapshot)
      },
    }).id

    activeUndo = entry
    setActiveReplaceUndoCleanup(() => forgetTemplateUndo())
  }

  function requestTemplate(
    id: StarterTemplateId,
    inputMethod: TemplateInputMethod = 'picker'
  ): boolean {
    if (!resolveStarterTemplateId(id)) return false

    if (!hasContent.value) {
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
    pendingTemplateId.value = null
    pendingTemplateInputMethod = 'picker'
    applyTemplate(id, inputMethod)
  }

  function cancelPendingTemplate() {
    pendingTemplateId.value = null
    pendingTemplateInputMethod = 'picker'
  }

  return {
    pendingTemplateId,
    templateName,
    templateTagline,
    requestTemplate,
    confirmPendingTemplate,
    cancelPendingTemplate,
    applyTemplate,
    forgetTemplateUndo,
  }
}
