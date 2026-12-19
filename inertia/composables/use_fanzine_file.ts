import { ref } from 'vue'
import { useI18n } from '~/composables/use_i18n'
import { useZineAnalytics } from '~/composables/use_zine_analytics'
import { retainSnapshotObjectUrls, useZineStore } from '~/composables/use_zine_store'
import { useZineToast } from '~/composables/use_zine_toast'
import type {
  FanzineFileErrorCode,
  FanzineImportWarning,
  HydratedZineDocument,
} from '~/types/fanzine_file'
import {
  exportErrorKey,
  exportZineToFanzineFile,
  hydrateUnpackedFanzineInBrowser,
  readFanzineFromFile,
} from '~/utils/fanzine_browser'
import { FanzineFileError } from '~/utils/fanzine_format'
import { ensureZineFontsLoaded } from '~/utils/zine_fonts'

export type FanzineExportInputMethod =
  'topbar_menu' | 'review_panel' | 'ready_dialog' | 'keyboard' | 'cloud_recovery' | 'local_recovery'
export type FanzineImportInputMethod =
  'topbar_menu' | 'empty_state' | 'drag_drop' | 'keyboard' | 'pwa_launch'

export type PreparedFanzineFile = {
  displayName: string
  previewUrl: string | null
  document: HydratedZineDocument
  assetCount: number
  warnings: FanzineImportWarning[]
  inputMethod: FanzineImportInputMethod
}

type BeforeExportHook = () => Promise<() => void>

const ERROR_MESSAGE_KEYS: Record<FanzineFileErrorCode, string> = {
  FILE_TOO_LARGE: 'editor.file.errors.tooLarge',
  ARCHIVE_LIMIT_EXCEEDED: 'editor.file.errors.tooLarge',
  UNSUPPORTED_VERSION: 'editor.file.errors.unsupportedVersion',
  UNSUPPORTED_FORMAT: 'editor.file.errors.unsupportedFormat',
  MISSING_ASSET: 'editor.file.errors.invalidAsset',
  INVALID_ASSET: 'editor.file.errors.invalidAsset',
  UNSAFE_PATH: 'editor.file.errors.corrupt',
  INVALID_ARCHIVE: 'editor.file.errors.corrupt',
  MISSING_MANIFEST: 'editor.file.errors.corrupt',
  INVALID_MANIFEST: 'editor.file.errors.corrupt',
  MISSING_DOCUMENT: 'editor.file.errors.corrupt',
  INVALID_DOCUMENT: 'editor.file.errors.corrupt',
}

const isExportingFile = ref(false)
let beforeExportHook: BeforeExportHook | null = null

export function registerBeforeFanzineExport(hook: BeforeExportHook | null) {
  beforeExportHook = hook
}

export function useFanzineFile() {
  const {
    state,
    documentGeneration,
    elementCount,
    hasPendingImages,
    captureSnapshot,
    loadDocument,
    revokeSnapshotObjectUrls,
  } = useZineStore()
  const isImportingFile = ref(false)
  const { t, locale } = useI18n()
  const toast = useZineToast()
  const { trackZineEvent, trackZineException } = useZineAnalytics()

  function showImportError(error: unknown, inputMethod: FanzineImportInputMethod) {
    const code: FanzineFileErrorCode =
      error instanceof FanzineFileError ? error.code : 'INVALID_ARCHIVE'

    trackZineEvent('zine_file_import_failed', {
      error_code: code,
      input_method: inputMethod,
      element_count: elementCount.value,
    })
    if (!(error instanceof FanzineFileError)) {
      trackZineException(error, { error_source: 'fanzine_file_import', input_method: inputMethod })
    }
    toast.add({
      color: 'error',
      title: t('editor.file.errors.importTitle'),
      description: t(ERROR_MESSAGE_KEYS[code]),
    })
  }

  async function prepareFanzineFile(
    file: File,
    inputMethod: FanzineImportInputMethod
  ): Promise<PreparedFanzineFile | undefined> {
    if (isImportingFile.value) return
    isImportingFile.value = true
    const generation = documentGeneration.value
    try {
      const unpacked = await readFanzineFromFile(file)
      if (generation !== documentGeneration.value) return
      const document = await hydrateUnpackedFanzineInBrowser(unpacked)
      if (generation !== documentGeneration.value) {
        revokeSnapshotObjectUrls(document)
        return
      }
      const preview = unpacked.preview
      return {
        displayName: document.documentMeta.title.trim() || file.name,
        previewUrl: preview
          ? URL.createObjectURL(new Blob([preview.bytes], { type: preview.mimeType }))
          : null,
        document,
        inputMethod,
        assetCount: unpacked.assets.size,
        warnings: unpacked.warnings,
      }
    } catch (error) {
      if (generation === documentGeneration.value) showImportError(error, inputMethod)
    } finally {
      isImportingFile.value = false
    }
  }

  function discardPreparedFile(file: PreparedFanzineFile) {
    if (file.previewUrl) URL.revokeObjectURL(file.previewUrl)
    revokeSnapshotObjectUrls(file.document)
  }

  function openPreparedFile(file: PreparedFanzineFile, hadExistingContent: boolean) {
    const { document, inputMethod, displayName, assetCount, warnings } = file
    if (file.previewUrl) URL.revokeObjectURL(file.previewUrl)
    loadDocument(document)
    void ensureZineFontsLoaded(Object.values(state.value.elements))

    trackZineEvent('zine_file_imported', {
      input_method: inputMethod,
      element_count: elementCount.value,
      asset_count: assetCount,
      warning_count: warnings.length,
      had_existing_content: hadExistingContent,
    })
    toast.add({
      title: t('editor.file.importSuccess', { name: displayName }),
      description: t('editor.file.importSuccessDescription'),
    })
    if (!warnings.length) return
    const hasUnknownFont = warnings.some((warning) => warning.code === 'UNKNOWN_FONT')
    toast.add({
      color: 'warning',
      title: t('editor.file.warnings.title'),
      description: t(
        hasUnknownFont ? 'editor.file.warnings.unknownFont' : 'editor.file.warnings.generic'
      ),
    })
  }

  async function exportFanzine(
    inputMethod: FanzineExportInputMethod,
    options: { beforeDiscard?: boolean; pendingTitle?: string } = {}
  ): Promise<string | null> {
    if (isExportingFile.value) return t('editor.file.errors.exportFailed')
    if (hasPendingImages.value) {
      const message = t('editor.file.errors.imagesLoading')
      if (!options.beforeDiscard) toast.add({ color: 'warning', title: message })
      return message
    }
    isExportingFile.value = true
    const startedAt = performance.now()
    let releaseImages: (() => void) | undefined

    try {
      const onStarted = await beforeExportHook?.()
      const snapshot = { ...state.value, ...captureSnapshot() }
      if (options.pendingTitle !== undefined) snapshot.documentMeta.title = options.pendingTitle
      releaseImages = retainSnapshotObjectUrls(snapshot)
      const result = await exportZineToFanzineFile(snapshot, {
        locale: locale.value,
      })

      onStarted?.()
      trackZineEvent('zine_file_exported', {
        input_method: inputMethod,
        element_count: result.elementCount,
        asset_count: result.assetCount,
        bytes: result.bytes,
        has_preview: result.hasPreview,
        duration_ms: Math.round(performance.now() - startedAt),
      })

      if (!options.beforeDiscard) {
        toast.add({
          title: t('editor.file.exportSuccess'),
          description: t('editor.file.exportSuccessDescription', { filename: result.filename }),
        })
      }
      return null
    } catch (error) {
      trackZineEvent('zine_file_export_failed', {
        input_method: inputMethod,
        element_count: elementCount.value,
        duration_ms: Math.round(performance.now() - startedAt),
      })
      trackZineException(error, { error_source: 'fanzine_file_export', input_method: inputMethod })
      const key = exportErrorKey(error)
      const description = t(
        key === 'editor.file.errors.originalUnavailable' &&
          inputMethod === 'cloud_recovery' &&
          !navigator.onLine
          ? 'zines.recovery.missingOriginals'
          : key
      )
      if (!options.beforeDiscard) {
        toast.add({
          color: 'error',
          title: t('editor.file.errors.exportTitle'),
          description,
        })
      }
      return description
    } finally {
      releaseImages?.()
      isExportingFile.value = false
    }
  }

  return {
    isExportingFile,
    isImportingFile,
    exportFanzine,
    prepareFanzineFile,
    openPreparedFile,
    discardPreparedFile,
  }
}
