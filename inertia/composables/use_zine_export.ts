import { EditorOperation } from '~/utils/editor_operation'
import { computed, ref } from 'vue'
import { useI18n } from '~/composables/use_i18n'
import { retainSnapshotObjectUrls, useZineStore } from '~/composables/use_zine_store'
import { useZineAnalytics } from '~/composables/use_zine_analytics'
import { exportSocialCarouselZip } from '~/utils/export_social'
import {
  DIGITAL_PDF_FILENAMES,
  PRINT_PDF_FILENAME,
  SOCIAL_CAROUSEL_FILENAME,
  type SocialCarouselAspect,
  type SocialCarouselBackdrop,
} from '~/utils/zine_layout'

export type ExportInputMethod = 'review' | 'pdf_ready_dialog'

export type PdfExportFormat =
  'print_sheet' | 'digital_pages' | 'digital_spreads' | 'social_carousel'

export type ZineExportOptions = {
  socialAspect?: SocialCarouselAspect
  socialBackdrop?: SocialCarouselBackdrop
}

const PDF_EXPORT_FILENAMES: Record<PdfExportFormat, string> = {
  print_sheet: PRINT_PDF_FILENAME,
  digital_pages: DIGITAL_PDF_FILENAMES.pages,
  digital_spreads: DIGITAL_PDF_FILENAMES.spreads,
  social_carousel: SOCIAL_CAROUSEL_FILENAME,
}

export function getPdfExportFilename(format: PdfExportFormat): string {
  return PDF_EXPORT_FILENAMES[format]
}

const isExporting = ref(false)
const lastExportFormat = ref<PdfExportFormat>('print_sheet')
const lastSocialAspect = ref<SocialCarouselAspect>('4:5')
const lastSocialBackdrop = ref<SocialCarouselBackdrop>('studio')
const failureKey = ref('')
const exportContext = ref(0)

export async function loadPdfExporter() {
  // WebKit can cache a failed static dependency of export_pdf. Load jsPDF directly
  // so a transient network failure can be retried without reloading the draft.
  await import('jspdf')
  return import('~/utils/export_pdf')
}

function resetExportFeedback() {
  // The download can finish, but its result belongs to the previous review.
  exportContext.value++
  failureKey.value = ''
}

export function useZineExport() {
  const { state, elementCount, captureSnapshot } = useZineStore()
  const { trackZineEvent, trackEditorFailure } = useZineAnalytics()
  const { t } = useI18n()
  const exportError = computed(() => (failureKey.value ? t(failureKey.value) : ''))

  function buildExportEventProperties(
    inputMethod: ExportInputMethod,
    format: PdfExportFormat,
    socialOptions: { aspect: SocialCarouselAspect; backdrop: SocialCarouselBackdrop }
  ) {
    if (format === 'print_sheet') {
      return {
        page_id: state.value.selectedPageId,
        element_count: elementCount.value,
        export_format: format,
        export_guides: state.value.exportGuides,
        export_safe_margins: state.value.exportSafeMargins !== false,
        input_method: inputMethod,
      }
    }

    if (format === 'social_carousel') {
      return {
        page_id: state.value.selectedPageId,
        element_count: elementCount.value,
        export_format: format,
        social_aspect: socialOptions.aspect,
        social_backdrop: socialOptions.backdrop,
        input_method: inputMethod,
      }
    }

    return {
      page_id: state.value.selectedPageId,
      element_count: elementCount.value,
      export_format: format,
      input_method: inputMethod,
    }
  }

  // Resolves to true when the exported file was generated and handed to the browser.
  async function exportPdf(
    inputMethod: ExportInputMethod,
    format: PdfExportFormat = 'print_sheet',
    options: ZineExportOptions = {}
  ): Promise<boolean> {
    if (isExporting.value) return false

    const socialOptions = {
      aspect: options.socialAspect ?? lastSocialAspect.value,
      backdrop: options.socialBackdrop ?? lastSocialBackdrop.value,
    }

    const context = exportContext.value
    failureKey.value = ''
    isExporting.value = true
    const startedAt = performance.now()
    const eventProperties = buildExportEventProperties(inputMethod, format, socialOptions)

    trackZineEvent('zine_pdf_export_started', eventProperties)

    let errorKey =
      format === 'social_carousel' ? 'editor.export.socialFailed' : 'editor.export.failed'
    const operation = new EditorOperation('snapshot')
    let releaseImages: (() => void) | undefined
    try {
      // The user can reset or edit the document while fonts, images or jsPDF load.
      const snapshot = { ...state.value, ...captureSnapshot() }
      releaseImages = retainSnapshotObjectUrls(snapshot)
      if (format === 'social_carousel') {
        operation.step('render')
        await exportSocialCarouselZip(snapshot, {
          aspect: socialOptions.aspect,
          backdrop: socialOptions.backdrop,
        })
        lastSocialAspect.value = socialOptions.aspect
        lastSocialBackdrop.value = socialOptions.backdrop
      } else {
        errorKey = 'editor.export.loadFailed'
        operation.step('load_exporter')
        const { exportDigitalZinePdf, exportZinePdf } = await loadPdfExporter()
        operation.step('render')
        errorKey = 'editor.export.failed'

        if (format === 'print_sheet') {
          await exportZinePdf(snapshot)
        } else {
          await exportDigitalZinePdf(snapshot, {
            layout: format === 'digital_spreads' ? 'spreads' : 'pages',
          })
        }
      }

      lastExportFormat.value = format
      trackZineEvent('zine_pdf_export_succeeded', {
        ...eventProperties,
        duration_ms: Math.round(performance.now() - startedAt),
      })

      return true
    } catch (error) {
      if (context === exportContext.value) failureKey.value = errorKey
      trackEditorFailure('zine_pdf_export_failed', operation, error, {
        ...eventProperties,
        duration_ms: Math.round(performance.now() - startedAt),
        error_source: format === 'social_carousel' ? 'social_carousel_export' : 'pdf_export',
      })

      return false
    } finally {
      releaseImages?.()
      isExporting.value = false
    }
  }

  return {
    isExporting,
    lastExportFormat,
    lastSocialAspect,
    lastSocialBackdrop,
    exportError,
    exportContext,
    resetExportFeedback,
    exportPdf,
  }
}
