import type {
  HostConfirmKind,
  HostNavigationPort,
  TimerHandle,
} from '../ports/host_navigation_port.js'

export type BrowserHostAdapterOptions = {
  confirmPrompt: (kind: HostConfirmKind) => boolean
  redirectToSignIn: (
    locale: string,
    callbacks: { onFinish: () => void; onCancel: () => void }
  ) => void
}

export class BrowserHostAdapter implements HostNavigationPort {
  readonly #options: BrowserHostAdapterOptions

  constructor(options: BrowserHostAdapterOptions) {
    this.#options = options
  }

  now(): number {
    return Date.now()
  }

  randomId(): string {
    if (globalThis.crypto?.randomUUID) {
      return globalThis.crypto.randomUUID()
    }
    return `zine-${Date.now()}-${Math.random().toString(16).slice(2)}`
  }

  randomUuid(): string | undefined {
    return globalThis.crypto?.randomUUID?.()
  }

  setTimeout(callback: () => void, delayMs: number): TimerHandle {
    if (typeof window === 'undefined') return null
    return window.setTimeout(callback, delayMs)
  }

  clearTimeout(handle: TimerHandle): void {
    if (typeof window === 'undefined' || typeof handle !== 'number') return
    window.clearTimeout(handle)
  }

  replaceEditorUrl(zineId: number, locale: string, isDefaultLocale: boolean): void {
    if (typeof window === 'undefined') return
    const targetPath = isDefaultLocale ? `/zines/${zineId}/edit` : `/${locale}/zines/${zineId}/edit`
    if (window.location.pathname === targetPath) return
    // Clear Inertia's /editor history payload so browser Back fetches the saved draft from the server.
    window.history.replaceState({}, '', targetPath)
  }

  confirm(kind: HostConfirmKind): boolean {
    return this.#options.confirmPrompt(kind)
  }

  redirectToSignIn(
    locale: string,
    callbacks: { onFinish: () => void; onCancel: () => void }
  ): void {
    this.#options.redirectToSignIn(locale, callbacks)
  }
}
