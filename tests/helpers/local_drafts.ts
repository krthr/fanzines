import type { BrowserContext } from 'playwright'

// Simulate browser storage rejecting a write at commit, even if put succeeded.
export async function abortLocalWrites(browserContext: BrowserContext, writes: 'first' | 'all') {
  await browserContext.addInitScript(`
    const put = IDBObjectStore.prototype.put
    IDBObjectStore.prototype.put = function (...args) {
      if (${writes === 'first'}) IDBObjectStore.prototype.put = put
      const request = put.apply(this, args)
      request.addEventListener('success', () => this.transaction.abort())
      return request
    }
  `)
}
