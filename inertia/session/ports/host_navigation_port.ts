export type HostConfirmKind = 'legacy_handoff' | 'overwrite_remix'

export type TimerHandle = unknown

export interface HostNavigationPort {
  now(): number
  randomUuid(): string
  setTimeout(callback: () => void, delayMs: number): TimerHandle
  clearTimeout(handle: TimerHandle): void
  replaceEditorUrl(zineId: number, locale: string, isDefaultLocale: boolean): void
  confirm(kind: HostConfirmKind): boolean
  redirectToSignIn(locale: string, callbacks: { onFinish: () => void; onCancel: () => void }): void
}
