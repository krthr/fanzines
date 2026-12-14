import type { ZineState } from '../types/zine.js'
import { draftOwner } from './ports/draft_storage_port.js'
import {
  createZineSession,
  type ZineSession,
  type ZineSessionConfig,
  type ZineSessionPorts,
} from './zine_session.js'

export interface ZineRuntime {
  openSession(config: ZineSessionConfig): ZineSession
  stageRemixHandoff(state: ZineState, options: { isOwner: boolean; locale: string }): Promise<void>
  hasLocalDraft(userId?: number): Promise<boolean>
  syncAccount(nextUserId: number | null, previousUserId: number | null): Promise<void>
  readonly activeSession: ZineSession | null
  readonly hasActiveContent: boolean
  subscribeContent(listener: (hasContent: boolean) => void): () => void
  dispose(): void
}

export function createZineRuntime(ports: ZineSessionPorts): ZineRuntime {
  let activeSession: ZineSession | null = null
  let unsubscribeSession: (() => void) | null = null
  let hasActiveContent = false
  const contentListeners = new Set<(hasContent: boolean) => void>()

  function setActiveContent(next: boolean) {
    if (hasActiveContent === next) return
    hasActiveContent = next
    for (const listener of contentListeners) {
      listener(next)
    }
  }

  function detachActiveSession() {
    unsubscribeSession?.()
    unsubscribeSession = null
    activeSession = null
    setActiveContent(false)
  }

  return {
    get activeSession() {
      return activeSession
    },

    get hasActiveContent() {
      return hasActiveContent
    },

    openSession(config) {
      if (activeSession && !activeSession.snapshot.disposed) {
        activeSession.dispose()
      }
      detachActiveSession()

      const session = createZineSession(ports, config)
      activeSession = session
      setActiveContent(session.snapshot.document.hasContent)
      unsubscribeSession = session.subscribe((snapshot) => {
        if (snapshot.disposed) {
          if (activeSession === session) detachActiveSession()
          return
        }
        setActiveContent(snapshot.document.hasContent)
      })
      return session
    },

    async stageRemixHandoff(state, options) {
      const packed = await ports.media.packFanzine(state, { locale: options.locale })
      await ports.storage.saveHandoff(packed.bytes, options.isOwner ? 'owner_remix' : 'remix')
    },

    async hasLocalDraft(userId?: number) {
      return ports.storage.hasLocal(draftOwner(userId))
    },

    async syncAccount(nextUserId, previousUserId) {
      if (previousUserId === null || nextUserId === previousUserId) {
        activeSession?.syncUser(nextUserId ?? undefined)
        return
      }
      activeSession?.dispose()
      detachActiveSession()
      await ports.storage.clearHandoff()
    },

    subscribeContent(listener) {
      contentListeners.add(listener)
      return () => {
        contentListeners.delete(listener)
      }
    },

    dispose() {
      activeSession?.dispose()
      detachActiveSession()
      contentListeners.clear()
    },
  }
}
