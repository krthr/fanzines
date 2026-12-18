import { ref } from 'vue'
import { isCloudDraft } from '~/composables/use_cloud_zine'
import { useI18n } from '~/composables/use_i18n'
import { usePageLayouts } from '~/composables/use_page_layouts'
import { useReplaceUndo } from '~/composables/use_replace_undo'
import { useZineAnalytics } from '~/composables/use_zine_analytics'
import { useZineEditorView } from '~/composables/use_zine_editor_view'
import {
  clearActiveReplaceUndo,
  registerZineSessionReset,
  retainSnapshotObjectUrls,
  useZineStore,
} from '~/composables/use_zine_store'
import { useZineToast } from '~/composables/use_zine_toast'
import type {
  FanzineFileErrorCode,
  FanzineImportWarning,
  UnpackedFanzine,
} from '~/types/fanzine_file'
import {
  exportErrorKey,
  exportZineToFanzineFile,
  hydrateUnpackedFanzineInBrowser,
  readFanzineFromFile,
} from '~/utils/fanzine_browser'
import { FanzineFileError, isFanzineFile } from '~/utils/fanzine_format'
import { ensureZineFontsLoaded } from '~/utils/zine_fonts'

export type FanzineExportInputMethod =
  'topbar_menu' | 'review_panel' | 'ready_dialog' | 'keyboard' | 'cloud_recovery' | 'local_recovery'
export type FanzineImportInputMethod =
  'topbar_menu' | 'empty_state' | 'drag_drop' | 'keyboard' | 'pwa_launch'

export type PendingFanzineImport = {
  fileName: string
  displayName: string
  previewUrl: string | null
  unpacked: UnpackedFanzine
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
const isImportingFile = ref(false)
const pendingImport = ref<PendingFanzineImport | null>(null)
let beforeExportHook: BeforeExportHook | null = null

export function registerBeforeFanzineExport(hook: BeforeExportHook | null) {
  beforeExportHook = hook
}

function revokePendingPreviewUrl(pending: PendingFanzineImport | null) {
  if (typeof window !== 'undefined' && pending?.previewUrl?.startsWith('blob:')) {
    URL.revokeObjectURL(pending.previewUrl)
  }
}

function resetPendingImport() {
  revokePendingPreviewUrl(pendingImport.value)
  pendingImport.value = null
}

registerZineSessionReset(resetPendingImport)

const getDisplayName = (fileName: string, title: string) => title.trim() || fileName

export function useFanzineFile() {
  const {
    state,
    elementCount,
    hasDraft,
    hasPendingImages,
    captureSnapshot,
    loadDocument,
    revokeSnapshotObjectUrls,
  } = useZineStore()
  const { mode, isPdfReadyOpen, isTemplatesModalOpen } = useZineEditorView()
  const { forgetLayouts } = usePageLayouts()
  const { offerUndo } = useReplaceUndo()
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

  async function applyUnpackedFanzine(
    fileName: string,
    unpacked: UnpackedFanzine,
    inputMethod: FanzineImportInputMethod,
    hadExistingContent: boolean
  ): Promise<boolean> {
    if (isImportingFile.value) return false
    isImportingFile.value = true

    const target = state.value.elements
    try {
      const hydrated = await hydrateUnpackedFanzineInBrowser(unpacked)
      if (
        target !== state.value.elements ||
        (!hadExistingContent && (hasDraft.value || hasPendingImages.value))
      ) {
        revokeSnapshotObjectUrls({ ...captureSnapshot(), ...hydrated })
        return false
      }
      clearActiveReplaceUndo()
      forgetLayouts()

      const previousSnapshot = hadExistingContent && !isCloudDraft.value ? captureSnapshot() : null
      loadDocument(hydrated, { preserveObjectUrls: Boolean(previousSnapshot) })
      mode.value = 'design'
      isPdfReadyOpen.value = false
      isTemplatesModalOpen.value = false
      void ensureZineFontsLoaded(Object.values(state.value.elements))

      trackZineEvent('zine_file_imported', {
        input_method: inputMethod,
        element_count: elementCount.value,
        asset_count: unpacked.assets.size,
        warning_count: unpacked.warnings.length,
        had_existing_content: hadExistingContent,
      })

      const displayName = getDisplayName(fileName, unpacked.document.metadata.title)
      if (previousSnapshot) {
        offerUndo({
          snapshot: previousSnapshot,
          title: t('editor.file.importSuccess', { name: displayName }),
          description: t('editor.file.importSuccessUndoDescription'),
          onUndo: () =>
            trackZineEvent('zine_file_import_undone', { element_count: elementCount.value }),
        })
      } else {
        toast.add({
          title: t('editor.file.importSuccess', { name: displayName }),
          description: t('editor.file.importSuccessDescription'),
        })
      }

      if (unpacked.warnings.length > 0) {
        const hasUnknownFont = unpacked.warnings.some(
          (w: FanzineImportWarning) => w.code === 'UNKNOWN_FONT'
        )
        toast.add({
          color: 'warning',
          title: t('editor.file.warnings.title'),
          description: t(
            hasUnknownFont ? 'editor.file.warnings.unknownFont' : 'editor.file.warnings.generic'
          ),
        })
      }
      return true
    } catch (error) {
      showImportError(error, inputMethod)
      return false
    } finally {
      isImportingFile.value = false
    }
  }

  async function openFanzineFile(
    file: File,
    inputMethod: FanzineImportInputMethod
  ): Promise<boolean> {
    if (isImportingFile.value) return false
    isImportingFile.value = true
    const target = state.value.elements
    let unpacked: UnpackedFanzine

    try {
      unpacked = await readFanzineFromFile(file)
    } catch (error) {
      showImportError(error, inputMethod)
      return false
    } finally {
      isImportingFile.value = false
    }

    if (target !== state.value.elements) return false
    if (!hasDraft.value && !hasPendingImages.value)
      return applyUnpackedFanzine(file.name, unpacked, inputMethod, false)

    revokePendingPreviewUrl(pendingImport.value)
    pendingImport.value = {
      fileName: file.name,
      displayName: getDisplayName(file.name, unpacked.document.metadata.title),
      previewUrl:
        typeof window !== 'undefined' && unpacked.preview
          ? URL.createObjectURL(
              new Blob([unpacked.preview.bytes], { type: unpacked.preview.mimeType })
            )
          : null,
      unpacked,
      inputMethod,
    }
    return false
  }

  async function confirmPendingImport(): Promise<boolean> {
    const pending = pendingImport.value
    if (!pending || isImportingFile.value) return false
    // Keep the original covered until incoming images have decoded or failed.
    try {
      return await applyUnpackedFanzine(
        pending.fileName,
        pending.unpacked,
        pending.inputMethod,
        true
      )
    } finally {
      if (pendingImport.value === pending) resetPendingImport()
    }
  }

  function cancelPendingImport() {
    revokePendingPreviewUrl(pendingImport.value)
    pendingImport.value = null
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
    pendingImport,
    exportFanzine,
    openFanzineFile,
    confirmPendingImport,
    cancelPendingImport,
    extractFanzineFile: (files: readonly File[]): File | null =>
      files.find((file) => isFanzineFile(file)) ?? null,
  }
}
