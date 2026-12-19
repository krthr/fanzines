import { DEFAULT_ZINE_PAGE_STYLE, ZINE_PAGE_IDS } from '../../shared/fanzine/document.js'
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

// A signed-in creator may still have an account draft from before first-edit autosave.
export async function recoverAccountDraft(page: Page) {
  await page.getByLabel('Fanzine title', { exact: true }).waitFor()
  const snapshot = {
    elements: {},
    pageElementIds: Object.fromEntries(ZINE_PAGE_IDS.map((id) => [id, []])),
    pageStyles: Object.fromEntries(ZINE_PAGE_IDS.map((id) => [id, DEFAULT_ZINE_PAGE_STYLE])),
    selectedPageId: 'front-cover',
    exportGuides: true,
    exportSafeMargins: true,
    documentMeta: { title: 'Earlier draft', createdAt: null },
  }
  await page.evaluate(`new Promise((resolve, reject) => {
    const owner = localStorage.getItem('fanzines-draft-owner')
    if (!owner?.startsWith('user:')) throw new Error('Expected a signed-in editor')
    const open = indexedDB.open('fanzines-local', 1)
    open.onupgradeneeded = () => open.result.createObjectStore('drafts')
    open.onerror = () => reject(open.error)
    open.onsuccess = () => {
      const db = open.result
      const tx = db.transaction('drafts', 'readwrite')
      tx.objectStore('drafts').put(${JSON.stringify(snapshot)}, owner)
      tx.oncomplete = () => resolve()
      tx.onabort = () => reject(tx.error)
      db.close()
    }
  })`)
  await page.reload()
  await page.assertInputValue(page.getByTestId('editor-title-input'), 'Earlier draft')
}
