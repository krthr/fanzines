import type {
  HostConfirmKind,
  HostNavigationPort,
  TimerHandle,
} from '../ports/host_navigation_port.js'

type ScheduledTimer = {
  id: number
  runAt: number
  callback: () => void
}

export class FakeHostAdapter implements HostNavigationPort {
  readonly replacedUrls: string[] = []
  readonly signInRedirects: string[] = []
  readonly confirmPrompts: HostConfirmKind[] = []

  #nowMs: number
  #idCounter = 0
  #uuidCounter = 0
  #uuidEnabled = true
  #timerCounter = 0
  #timers = new Map<number, ScheduledTimer>()
  #confirmAnswers = new Map<HostConfirmKind, boolean>()

  constructor(startMs = Date.parse('2026-12-14T20:00:00.000Z')) {
    this.#nowMs = startMs
  }

  get activeTimerCount(): number {
    return this.#timers.size
  }

  get lastReplacedUrl(): string | undefined {
    return this.replacedUrls.at(-1)
  }

  setUuidEnabled(enabled: boolean) {
    this.#uuidEnabled = enabled
  }

  setConfirmAnswer(kind: HostConfirmKind, answer: boolean) {
    this.#confirmAnswers.set(kind, answer)
  }

  advanceTime(ms: number) {
    const target = this.#nowMs + ms
    while (true) {
      let next: ScheduledTimer | undefined
      for (const timer of this.#timers.values()) {
        if (timer.runAt <= target && (!next || timer.runAt < next.runAt)) {
          next = timer
        }
      }
      if (!next) break
      this.#timers.delete(next.id)
      this.#nowMs = next.runAt
      next.callback()
    }
    this.#nowMs = target
  }

  now(): number {
    return this.#nowMs
  }

  randomId(): string {
    return `el-${++this.#idCounter}`
  }

  randomUuid(): string | undefined {
    if (!this.#uuidEnabled) return undefined
    return `00000000-0000-4000-8000-${String(++this.#uuidCounter).padStart(12, '0')}`
  }

  setTimeout(callback: () => void, delayMs: number): TimerHandle {
    const id = ++this.#timerCounter
    this.#timers.set(id, { id, runAt: this.#nowMs + delayMs, callback })
    return id
  }

  clearTimeout(handle: TimerHandle): void {
    if (typeof handle === 'number') {
      this.#timers.delete(handle)
    }
  }

  replaceEditorUrl(zineId: number, locale: string, isDefaultLocale: boolean): void {
    const path = isDefaultLocale ? `/zines/${zineId}/edit` : `/${locale}/zines/${zineId}/edit`
    this.replacedUrls.push(path)
  }

  confirm(kind: HostConfirmKind): boolean {
    this.confirmPrompts.push(kind)
    return this.#confirmAnswers.get(kind) ?? true
  }

  redirectToSignIn(
    locale: string,
    callbacks: { onFinish: () => void; onCancel: () => void }
  ): void {
    this.signInRedirects.push(locale)
    callbacks.onFinish()
  }
}
