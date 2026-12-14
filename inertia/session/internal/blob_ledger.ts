import { getElementImageSrc, type ZineElement, type ZineSnapshot } from '../../types/zine.js'
import { collectImageSrcs } from './snapshot_helpers.js'

type RetainEntry = {
  count: number
  pending: boolean
}

export class BlobLedger {
  readonly #retained = new Map<string, RetainEntry>()
  readonly #revoke: (url: string) => void
  readonly #isLive: (url: string) => boolean

  constructor(revoke: (url: string) => void, isLive: (url: string) => boolean) {
    this.#revoke = revoke
    this.#isLive = isLive
  }

  retainUrl(url: string | null | undefined): () => void {
    if (!url?.startsWith('blob:')) return () => {}
    const entry = this.#retained.get(url) ?? { count: 0, pending: false }
    entry.count += 1
    this.#retained.set(url, entry)

    let released = false
    return () => {
      if (released) return
      released = true
      const current = this.#retained.get(url)
      if (!current || --current.count > 0) return
      this.#retained.delete(url)
      if (current.pending && !this.#isLive(url)) {
        this.#revoke(url)
      }
    }
  }

  retainSnapshot(snapshot: Pick<ZineSnapshot, 'elements'>): () => void {
    const urls = [...collectImageSrcs(snapshot.elements)].filter((src) => src.startsWith('blob:'))
    for (const url of urls) {
      const entry = this.#retained.get(url) ?? { count: 0, pending: false }
      entry.count += 1
      this.#retained.set(url, entry)
    }

    let released = false
    return () => {
      if (released) return
      released = true
      for (const url of urls) {
        const entry = this.#retained.get(url)
        if (!entry || --entry.count > 0) continue
        this.#retained.delete(url)
        if (entry.pending && !this.#isLive(url)) {
          this.#revoke(url)
        }
      }
    }
  }

  requestRevoke(url?: string | null) {
    if (!url?.startsWith('blob:')) return
    const entry = this.#retained.get(url)
    if (entry) {
      entry.pending = true
      return
    }
    if (!this.#isLive(url)) {
      this.#revoke(url)
    }
  }

  requestRevokeElement(element?: ZineElement) {
    this.requestRevoke(getElementImageSrc(element))
  }

  requestRevokeDropped(
    previousElements: Record<string, ZineElement>,
    nextElements: Record<string, ZineElement>
  ) {
    const nextSrcs = collectImageSrcs(nextElements)
    for (const src of collectImageSrcs(previousElements)) {
      if (!nextSrcs.has(src)) {
        this.requestRevoke(src)
      }
    }
  }

  dispose(liveElements: Record<string, ZineElement>) {
    const toRevoke = new Set<string>()
    for (const src of collectImageSrcs(liveElements)) {
      if (src.startsWith('blob:')) toRevoke.add(src)
    }
    for (const url of this.#retained.keys()) {
      toRevoke.add(url)
    }
    this.#retained.clear()
    for (const url of toRevoke) {
      this.#revoke(url)
    }
  }
}
