import type { ZineSnapshot } from '../../types/zine.js'
import { rewriteElementsImageSrcs } from '../../utils/cloud_asset_urls.js'
import type { BlobLedger } from './blob_ledger.js'
import { cloneZineSnapshot, serializeCanvasState } from './snapshot_helpers.js'

export type ReplaceUndoKind = 'file' | 'template' | 'discard'

export type ReplaceUndoView = {
  readonly kind: ReplaceUndoKind
  readonly token: string
  readonly label: string
}

type HistoryEntry = {
  snapshot: ZineSnapshot
  serialized: string
  release: () => void
}

type ReplaceUndoEntry = ReplaceUndoView & {
  snapshot: ZineSnapshot
  previewGuides: boolean
  release: () => void
}

export class HistoryEngine {
  readonly #maxEdits: number
  readonly #blobs: BlobLedger
  #entries: HistoryEntry[] = []
  #index = -1
  #gestureActive = false
  #replaceUndo: ReplaceUndoEntry | null = null
  #tokenCounter = 0

  constructor(blobs: BlobLedger, maxEdits = 30) {
    this.#blobs = blobs
    this.#maxEdits = maxEdits
  }

  get canUndo(): boolean {
    if (this.#gestureActive) return false
    if (this.#index > 0) return true
    return this.#replaceUndo?.kind === 'discard'
  }

  get canRedo(): boolean {
    if (this.#gestureActive) return false
    return this.#index >= 0 && this.#index < this.#entries.length - 1
  }

  get gestureActive(): boolean {
    return this.#gestureActive
  }

  get replaceUndo(): ReplaceUndoView | null {
    if (!this.#replaceUndo) return null
    const { kind, token, label } = this.#replaceUndo
    return { kind, token, label }
  }

  reset(baseSnapshot: ZineSnapshot) {
    this.#discardFrom(0)
    const cloned = cloneZineSnapshot(baseSnapshot)
    this.#entries.push({
      snapshot: cloned,
      serialized: serializeCanvasState(cloned),
      release: this.#blobs.retainSnapshot(cloned),
    })
    this.#index = 0
  }

  record(nextSnapshot: ZineSnapshot): {
    recorded: boolean
    before?: ZineSnapshot
    after?: ZineSnapshot
  } {
    if (this.#gestureActive) return { recorded: false }
    if (this.#entries.length === 0) {
      this.reset(nextSnapshot)
      return { recorded: false }
    }

    const serialized = serializeCanvasState(nextSnapshot)
    const current = this.#entries[this.#index]
    if (current && current.serialized === serialized) {
      return { recorded: false }
    }

    if (this.#replaceUndo?.kind === 'discard') {
      this.dismissReplaced()
    }

    this.#discardFrom(this.#index + 1)
    const cloned = cloneZineSnapshot(nextSnapshot)
    const before = current ? cloneZineSnapshot(current.snapshot) : undefined
    this.#entries.push({
      snapshot: cloned,
      serialized,
      release: this.#blobs.retainSnapshot(cloned),
    })
    if (this.#entries.length > this.#maxEdits + 1) {
      this.#entries.shift()?.release()
    }
    this.#index = this.#entries.length - 1
    return { recorded: true, before, after: cloneZineSnapshot(cloned) }
  }

  amendLatest(nextSnapshot: ZineSnapshot) {
    const current = this.#entries[this.#index]
    if (!current) return
    const cloned = cloneZineSnapshot(nextSnapshot)
    const nextRelease = this.#blobs.retainSnapshot(cloned)
    current.release()
    this.#entries[this.#index] = {
      snapshot: cloned,
      serialized: serializeCanvasState(cloned),
      release: nextRelease,
    }
  }

  beginGesture() {
    this.#gestureActive = true
  }

  endGesture(currentSnapshot: ZineSnapshot) {
    if (!this.#gestureActive) return { recorded: false }
    this.#gestureActive = false
    return this.record(currentSnapshot)
  }

  step(direction: -1 | 1):
    | {
        kind: 'canvas'
        snapshot: ZineSnapshot
      }
    | {
        kind: 'discard'
        snapshot: ZineSnapshot
        previewGuides: boolean
      }
    | null {
    if (this.#gestureActive) return null

    if (direction === -1 && this.#index <= 0 && this.#replaceUndo?.kind === 'discard') {
      const restored = this.restoreReplaced()
      if (!restored) return null
      return {
        kind: 'discard',
        snapshot: restored.snapshot,
        previewGuides: restored.previewGuides,
      }
    }

    const target = this.#index + direction
    const entry = this.#entries[target]
    if (!entry) return null

    const pageEntry = this.#entries[Math.max(this.#index, target)]!
    this.#index = target
    return {
      kind: 'canvas',
      snapshot: {
        ...cloneZineSnapshot(entry.snapshot),
        selectedPageId: pageEntry.snapshot.selectedPageId,
      },
    }
  }

  setReplaceUndo(input: {
    kind: ReplaceUndoKind
    label: string
    snapshot: ZineSnapshot
    previewGuides: boolean
  }): ReplaceUndoView {
    this.dismissReplaced()
    const cloned = cloneZineSnapshot(input.snapshot)
    const token = `replace-${++this.#tokenCounter}`
    this.#replaceUndo = {
      kind: input.kind,
      token,
      label: input.label,
      snapshot: cloned,
      previewGuides: input.previewGuides,
      release: this.#blobs.retainSnapshot(cloned),
    }
    return { kind: input.kind, token, label: input.label }
  }

  restoreReplaced(token?: string): {
    kind: ReplaceUndoKind
    snapshot: ZineSnapshot
    previewGuides: boolean
  } | null {
    if (!this.#replaceUndo) return null
    if (token && this.#replaceUndo.token !== token) return null

    const entry = this.#replaceUndo
    this.#replaceUndo = null
    const restored = cloneZineSnapshot(entry.snapshot)
    const previewGuides = entry.previewGuides
    this.reset(restored)
    entry.release()
    return { kind: entry.kind, snapshot: restored, previewGuides }
  }

  dismissReplaced(token?: string) {
    if (!this.#replaceUndo) return
    if (token && this.#replaceUndo.token !== token) return
    const entry = this.#replaceUndo
    this.#replaceUndo = null
    entry.release()
  }

  rewriteImageSrcs(transform: (src: string) => string) {
    for (const entry of this.#entries) {
      const replaced = rewriteElementsImageSrcs(entry.snapshot.elements, transform)
      if (replaced.size > 0) {
        const nextRelease = this.#blobs.retainSnapshot(entry.snapshot)
        entry.release()
        entry.release = nextRelease
        entry.serialized = serializeCanvasState(entry.snapshot)
      }
    }
    if (this.#replaceUndo) {
      const replaced = rewriteElementsImageSrcs(this.#replaceUndo.snapshot.elements, transform)
      if (replaced.size > 0) {
        const nextRelease = this.#blobs.retainSnapshot(this.#replaceUndo.snapshot)
        this.#replaceUndo.release()
        this.#replaceUndo.release = nextRelease
      }
    }
  }

  dispose() {
    this.#gestureActive = false
    this.#discardFrom(0)
    this.dismissReplaced()
  }

  #discardFrom(start: number) {
    for (const entry of this.#entries.splice(start)) {
      entry.release()
    }
    if (this.#index >= this.#entries.length) {
      this.#index = this.#entries.length - 1
    }
  }
}
