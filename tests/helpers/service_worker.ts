import { readFile } from 'node:fs/promises'
import vm from 'node:vm'
import app from '@adonisjs/core/services/app'
import type { SwFetchEvent, SwMessageEvent } from '#tests/helpers/types'

export async function bootServiceWorker() {
  const source = await readFile(app.publicPath('sw.js'), 'utf8')
  const stores = new Map<string, Map<string, unknown>>()
  const fetchedUrls: string[] = []
  const listeners = new Map<string, Array<(event: unknown) => void>>()

  const sandbox: Record<string, unknown> = {
    URL,
    Response,
    caches: {
      open: async (name: string) => {
        const existing = stores.get(name)
        const store = existing ?? new Map<string, unknown>()
        if (!existing) stores.set(name, store)

        return {
          match: async (key: string) => store.get(key),
          put: async (key: string, value: unknown) => {
            store.set(key, value)
          },
          keys: async () => Array.from(store.keys()),
          delete: async (key: string) => store.delete(key),
        }
      },
      delete: async (name: string) => stores.delete(name),
      keys: async () => Array.from(stores.keys()),
    },
    fetch: async (input: string | { url: string }) => {
      const url = typeof input === 'string' ? input : input.url
      fetchedUrls.push(url)
      return {
        ok: true,
        status: 200,
        type: 'basic',
        redirected: false,
        headers: new Headers({ 'content-type': 'text/html; charset=utf-8' }),
        clone() {
          return this
        },
      }
    },
    self: {
      location: { origin: 'https://fanzines.app' },
      skipWaiting: () => {},
      clients: { claim: async () => {} },
      addEventListener: (type: string, handler: (event: unknown) => void) => {
        const list = listeners.get(type) ?? []
        list.push(handler)
        listeners.set(type, list)
      },
    },
  }

  vm.runInNewContext(source, sandbox)

  async function dispatchFetch(path: string, mode = 'navigate') {
    const responses: Promise<unknown>[] = []
    const pending: Promise<unknown>[] = []
    const event: SwFetchEvent = {
      request: {
        url: `https://fanzines.app${path}`,
        method: 'GET',
        mode,
        headers: new Headers(),
      },
      respondWith: (promise) => {
        responses.push(promise)
      },
      waitUntil: (promise) => {
        pending.push(promise)
      },
    }
    for (const handler of listeners.get('fetch') ?? []) {
      handler(event)
    }
    await Promise.all(responses)
    await Promise.all(pending)
  }

  async function dispatchMessage(data: unknown) {
    const pending: Promise<unknown>[] = []
    const event: SwMessageEvent = {
      data,
      waitUntil: (promise) => {
        pending.push(promise)
      },
    }
    for (const handler of listeners.get('message') ?? []) {
      handler(event)
    }
    await Promise.all(pending)
  }

  function cachedKeysMatching(prefix: string): string[] {
    const result: string[] = []
    for (const [cacheName, entries] of stores.entries()) {
      if (cacheName.includes(prefix)) {
        result.push(...entries.keys())
      }
    }
    return result
  }

  return { dispatchFetch, dispatchMessage, cachedKeysMatching, fetchedUrls }
}
