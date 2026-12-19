import type { BrowserContext, Page } from 'playwright'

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

// This is the on-disk format from before Remixes stopped using the Google handoff store.
export async function seedLegacyHandoff(
  page: Page,
  record: {
    intent: 'remix' | 'owner_remix' | 'save'
    bytes: number[]
    userId?: number
    status?: 'pending' | 'failed'
  }
) {
  await page.evaluate(`new Promise((resolve, reject) => {
    const draft = ${JSON.stringify(record)}
    const name = 'fanzines-cloud-handoff'
    const key = crypto.randomUUID()
    const open = indexedDB.open(name, 1)
    open.onupgradeneeded = () => open.result.createObjectStore('drafts')
    open.onerror = () => reject(open.error)
    open.onsuccess = () => {
      const tx = open.result.transaction('drafts', 'readwrite')
      tx.objectStore('drafts').add({
        status: 'pending', ...draft, bytes: new Uint8Array(draft.bytes), savedAt: Date.now(),
      }, key)
      tx.oncomplete = () => {
        sessionStorage.setItem(name, key)
        resolve()
      }
      tx.onabort = () => reject(tx.error)
      open.result.close()
    }
  })`)
}
