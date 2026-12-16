import { ref } from 'vue'
import { useI18n } from '~/composables/use_i18n'
import { usePageLayouts } from '~/composables/use_page_layouts'
import { useZineAnalytics } from '~/composables/use_zine_analytics'
import { useZineEditorView } from '~/composables/use_zine_editor_view'
import {
  clearActiveReplaceUndo,
  retainSnapshotObjectUrls,
  setActiveReplaceUndoCleanup,
  useZineStore,
  type ZineSnapshot,
} from '~/composables/use_zine_store'
import { useZineToast } from '~/composables/use_zine_toast'
import type {
  FanzineFileErrorCode,
  FanzineImportWarning,
  UnpackedFanzine,
} from '~/types/fanzine_file'
import {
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

type FileImportUndoEntry = { fileName: string; snapshot: ZineSnapshot; toastId: number }
type BeforeExportHook = () => void | (() => void)

const UNDO_TOAST_DURATION_MS = 8000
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
let activeUndo: FileImportUndoEntry | null = null
let beforeExportHook: BeforeExportHook | null = null

export function registerBeforeFanzineExport(hook: BeforeExportHook | null) {
  beforeExportHook = hook
}

function revokePendingPreviewUrl(pending: PendingFanzineImport | null) {
  if (typeof window !== 'undefined' && pending?.previewUrl?.startsWith('blob:')) {
    URL.revokeObjectURL(pending.previewUrl)
  }
}

const getDisplayName = (fileName: string, title: string) => title.trim() || fileName

export function useFanzineFile() {
  const {
    state,
    elementCount,
    hasDraft,
    captureSnapshot,
    loadDocument,
    restoreSnapshot,
    revokeSnapshotObjectUrls,
  } = useZineStore()
  const { mode, isPdfReadyOpen, isTemplatesModalOpen } = useZineEditorView()
  const { forgetLayouts } = usePageLayouts()
  const { t, locale } = useI18n()
  const toast = useZineToast()
  const { trackZineEvent, trackZineException } = useZineAnalytics()

  function forgetFileImportUndo() {
    if (!activeUndo) return
    const entry = activeUndo
    activeUndo = null
    toast.remove(entry.toastId)
    revokeSnapshotObjectUrls(entry.snapshot)
  }

  function undoFileImport(entry: FileImportUndoEntry) {
    if (activeUndo !== entry) return
    activeUndo = null
    setActiveReplaceUndoCleanup(null)
    restoreSnapshot(entry.snapshot)
    forgetLayouts()
    trackZineEvent('zine_file_import_undone', { element_count: elementCount.value })
  }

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
      if (target !== state.value.elements || (!hadExistingContent && hasDraft.value)) {
        revokeSnapshotObjectUrls({ ...captureSnapshot(), ...hydrated })
        return false
      }
      clearActiveReplaceUndo()
      forgetLayouts()

      const previousSnapshot = hadExistingContent ? captureSnapshot() : null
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
        const entry: FileImportUndoEntry = {
          fileName: displayName,
          snapshot: previousSnapshot,
          toastId: 0,
        }
        entry.toastId = toast.add({
          title: t('editor.file.importSuccess', { name: displayName }),
          description: t('editor.file.importSuccessUndoDescription'),
          duration: UNDO_TOAST_DURATION_MS,
          actions: [
            {
              label: t('editor.starters.undo'),
              icon: 'i-lucide-undo-2',
              onClick: () => undoFileImport(entry),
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
        setActiveReplaceUndoCleanup(forgetFileImportUndo)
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
    if (!hasDraft.value) return applyUnpackedFanzine(file.name, unpacked, inputMethod, false)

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
    if (!pending) return false
    pendingImport.value = null
    revokePendingPreviewUrl(pending)
    return applyUnpackedFanzine(pending.fileName, pending.unpacked, pending.inputMethod, true)
  }

  function cancelPendingImport() {
    revokePendingPreviewUrl(pendingImport.value)
    pendingImport.value = null
  }

  async function exportFanzine(
    inputMethod: FanzineExportInputMethod,
    options: { beforeDiscard?: boolean } = {}
  ): Promise<boolean> {
    if (isExportingFile.value) return false
    isExportingFile.value = true
    const startedAt = performance.now()
    let releaseImages: (() => void) | undefined

    try {
      const onSaved = beforeExportHook?.()
      const snapshot = { ...state.value, ...captureSnapshot() }
      releaseImages = retainSnapshotObjectUrls(snapshot)
      const result = await exportZineToFanzineFile(snapshot, {
        locale: locale.value,
        beforeDiscard: options.beforeDiscard,
      })

      if (inputMethod !== 'cloud_recovery' && inputMethod !== 'local_recovery') onSaved?.()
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
      return true
    } catch (error) {
      trackZineEvent('zine_file_export_failed', {
        input_method: inputMethod,
        element_count: elementCount.value,
        duration_ms: Math.round(performance.now() - startedAt),
      })
      trackZineException(error, { error_source: 'fanzine_file_export', input_method: inputMethod })
      if (!options.beforeDiscard) {
        toast.add({
          color: 'error',
          title: t('editor.file.errors.exportTitle'),
          description: t('editor.file.errors.exportFailed'),
        })
      }
      return false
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
    forgetFileImportUndo,
    extractFanzineFile: (files: readonly File[]): File | null =>
      files.find((file) => isFanzineFile(file)) ?? null,
  }
}
