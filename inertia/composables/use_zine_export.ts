import { ref } from 'vue'
import { useI18n } from '~/composables/use_i18n'
import { useZineStore } from '~/composables/use_zine_store'
import { useZineAnalytics } from '~/composables/use_zine_analytics'
import type { DigitalPdfLayout } from '~/utils/export_pdf'

export type ExportInputMethod = 'review' | 'pdf_ready_dialog'

export type PdfExportFormat = 'print_sheet' | 'digital_pages' | 'digital_spreads'

const PDF_EXPORT_FILENAMES: Record<PdfExportFormat, string> = {
  print_sheet: 'fanzine-a4.pdf',
  digital_pages: 'fanzine-digital.pdf',
  digital_spreads: 'fanzine-digital-spreads.pdf',
}

export function getPdfExportFilename(format: PdfExportFormat): string {
  return PDF_EXPORT_FILENAMES[format]
}

const isExporting = ref(false)
const activeExportFormat = ref<PdfExportFormat | null>(null)
const lastExportFormat = ref<PdfExportFormat>('print_sheet')
const exportError = ref('')

export function useZineExport() {
  const { state, elementCount } = useZineStore()
  const { trackZineEvent, trackZineException } = useZineAnalytics()
  const { t } = useI18n()

  function buildExportEventProperties(inputMethod: ExportInputMethod, format: PdfExportFormat) {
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

    return {
      page_id: state.value.selectedPageId,
      element_count: elementCount.value,
      export_format: format,
      input_method: inputMethod,
    }
  }

  // Resolves to true when the PDF was generated and handed to the browser.
  async function exportPdf(
    inputMethod: ExportInputMethod,
    format: PdfExportFormat = 'print_sheet'
  ): Promise<boolean> {
    if (isExporting.value) return false

    exportError.value = ''
    isExporting.value = true
    activeExportFormat.value = format
    const startedAt = performance.now()
    const eventProperties = buildExportEventProperties(inputMethod, format)

    trackZineEvent('zine_pdf_export_started', eventProperties)

    try {
      const { exportDigitalZinePdf, exportZinePdf } = await import('~/utils/export_pdf')

      if (format === 'print_sheet') {
        await exportZinePdf(state.value)
      } else {
        await exportDigitalZinePdf(state.value, {
          layout: format === 'digital_spreads' ? 'spreads' : 'pages',
        })
      }

      lastExportFormat.value = format
      trackZineEvent('zine_pdf_export_succeeded', {
        ...eventProperties,
        duration_ms: Math.round(performance.now() - startedAt),
      })

      return true
    } catch (error) {
      exportError.value = t('editor.export.failed')
      trackZineEvent('zine_pdf_export_failed', {
        ...eventProperties,
        duration_ms: Math.round(performance.now() - startedAt),
      })
      trackZineException(error, {
        error_source: 'pdf_export',
        export_format: format,
        page_id: state.value.selectedPageId,
        element_count: elementCount.value,
      })

      return false
    } finally {
      isExporting.value = false
      activeExportFormat.value = null
    }
  }

  function exportDigitalPdf(
    layout: DigitalPdfLayout,
    inputMethod: ExportInputMethod
  ): Promise<boolean> {
    return exportPdf(inputMethod, layout === 'spreads' ? 'digital_spreads' : 'digital_pages')
  }

  return {
    isExporting,
    activeExportFormat,
    lastExportFormat,
    exportError,
    exportPdf,
    exportDigitalPdf,
  }
}
