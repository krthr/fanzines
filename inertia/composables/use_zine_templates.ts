import { ref } from 'vue'
import { useI18n } from '~/composables/use_i18n'
import { usePageLayouts } from '~/composables/use_page_layouts'
import { useZineAnalytics } from '~/composables/use_zine_analytics'
import { useZineStore, type ZineSnapshot } from '~/composables/use_zine_store'
import { useZineToast } from '~/composables/use_zine_toast'
import { PAGE_IDS, type PageId, type ZineElementDraft } from '~/types/zine'
import { fitTextHeight } from '~/utils/render_zine'
import { ensureZineFontsLoaded, isWebFont } from '~/utils/zine_fonts'
import { getTemplatePageStyles, getZineTemplate, type ZineTemplateId } from '~/utils/zine_templates'

export type TemplateInputMethod = 'picker' | 'url_param'

type TemplateUndoEntry = {
  templateId: ZineTemplateId
  snapshot: ZineSnapshot
  toastId: number
}

const UNDO_TOAST_DURATION_MS = 8000

const pendingTemplateId = ref<ZineTemplateId | null>(null)
let activeUndo: TemplateUndoEntry | null = null

function fitTextHeights(drafts: ZineElementDraft[]): ZineElementDraft[] {
  return drafts.map((draft) =>
    draft.type === 'text'
      ? { ...draft, height: Math.max(draft.height, fitTextHeight(draft)) }
      : draft
  )
}

export function useZineTemplates() {
  const {
    state,
    elementCount,
    hasContent,
    updateElement,
    captureSnapshot,
    replaceZine,
    restoreSnapshot,
    revokeSnapshotObjectUrls,
  } = useZineStore()
  const { buildLayout, forgetLayouts } = usePageLayouts()
  const { t } = useI18n()
  const toast = useZineToast()
  const { trackZineEvent } = useZineAnalytics()

  function templateName(id: ZineTemplateId) {
    return t(`editor.starters.items.${id}.name`)
  }

  function templateTagline(id: ZineTemplateId) {
    return t(`editor.starters.items.${id}.tagline`)
  }

  function buildTemplatePages(id: ZineTemplateId): Record<PageId, ZineElementDraft[]> {
    const template = getZineTemplate(id)
    if (!template) {
      return PAGE_IDS.reduce(
        (acc, pageId) => {
          acc[pageId] = []
          return acc
        },
        {} as Record<PageId, ZineElementDraft[]>
      )
    }

    return PAGE_IDS.reduce(
      (acc, pageId) => {
        acc[pageId] = fitTextHeights(buildLayout(template.pages[pageId]))
        return acc
      },
      {} as Record<PageId, ZineElementDraft[]>
    )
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
    restoreSnapshot(entry.snapshot)
    trackZineEvent('zine_template_undone', {
      template_id: entry.templateId,
      element_count: elementCount.value,
    })
  }

  function refitTemplateTextHeightsAfterFontLoad(drafts: ZineElementDraft[], elementIds: string[]) {
    const usesWebFont = drafts.some((draft) => draft.type === 'text' && isWebFont(draft.fontFamily))
    if (!usesWebFont) return

    void ensureZineFontsLoaded(drafts).then(() => {
      for (const id of elementIds) {
        const element = state.value.elements[id]
        if (element?.type !== 'text') continue

        const height = fitTextHeight(element)
        if (height > element.height) updateElement(id, { height })
      }
    })
  }

  function applyTemplate(id: ZineTemplateId, inputMethod: TemplateInputMethod) {
    const template = getZineTemplate(id)
    if (!template) return

    forgetTemplateUndo()
    forgetLayouts()

    const previousSnapshot = captureSnapshot()
    const pages = buildTemplatePages(template.id)
    const pageStyles = getTemplatePageStyles(template)
    const elementIds = replaceZine(pages, pageStyles, { preserveObjectUrls: true })
    const allDrafts = PAGE_IDS.flatMap((pageId) => pages[pageId])

    refitTemplateTextHeightsAfterFontLoad(allDrafts, elementIds)

    trackZineEvent('zine_template_applied', {
      template_id: template.id,
      input_method: inputMethod,
      element_count: elementCount.value,
    })

    const entry: TemplateUndoEntry = {
      templateId: template.id,
      snapshot: previousSnapshot,
      toastId: 0,
    }

    entry.toastId = toast.add({
      title: t('editor.starters.applied', { template: templateName(template.id) }),
      description: t('editor.starters.appliedDescription'),
      duration: UNDO_TOAST_DURATION_MS,
      actions: [
        {
          label: t('editor.starters.undo'),
          icon: 'i-lucide-undo-2',
          onClick: () => undoTemplate(entry),
        },
      ],
    }).id

    activeUndo = entry
  }

  function requestTemplate(id: ZineTemplateId): boolean {
    if (!getZineTemplate(id)) return false

    if (!hasContent.value) {
      applyTemplate(id, 'picker')
      return true
    }

    pendingTemplateId.value = id
    return false
  }

  function confirmPendingTemplate() {
    const id = pendingTemplateId.value
    if (!id) return

    pendingTemplateId.value = null
    applyTemplate(id, 'picker')
  }

  function cancelPendingTemplate() {
    pendingTemplateId.value = null
  }

  return {
    pendingTemplateId,
    templateName,
    templateTagline,
    buildTemplatePages,
    requestTemplate,
    confirmPendingTemplate,
    cancelPendingTemplate,
    applyTemplate,
    forgetTemplateUndo,
  }
}
