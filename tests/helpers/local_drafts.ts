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
  const pageIds = ['front-cover', 'p1', 'p2', 'p3', 'p4', 'p5', 'p6', 'back-cover']
  const style = { backgroundColor: '#ffffff', texture: 'none' }
  const snapshot = {
    elements: {},
    pageElementIds: Object.fromEntries(pageIds.map((id) => [id, []])),
    pageStyles: Object.fromEntries(pageIds.map((id) => [id, style])),
    selectedPageId: 'front-cover',
    exportGuides: true,
    exportSafeMargins: true,
    documentMeta: { title: 'Earlier draft', createdAt: null },
  }
  // flow-allow flow-design-tests: only an older release can create this account draft, so seed the old IndexedDB record before reopening it through the editor.
  await page.evaluate(`new Promise((resolve, reject) => {
    const owner = localStorage.getItem('fanzines-draft-owner')
    if (!owner?.startsWith('user:')) throw new Error('Expected a signed-in editor')
    const open = indexedDB.open('fanzines-local', 1)
    open.onupgradeneeded = () => open.result.createObjectStore('drafts')
    open.onerror = () => reject(open.error)
    open.onsuccess = () => {
      const db = open.result
      const tx = db.transaction('drafts', 'readwrite')
      const drafts = tx.objectStore('drafts')
      drafts.put(${JSON.stringify(snapshot)}, owner)
      drafts.put(1, [owner, 'revision'])
      tx.oncomplete = () => resolve()
      tx.onabort = () => reject(tx.error)
      db.close()
    }
  })`)
  await page.reload()
  await page.assertInputValue(page.getByTestId('editor-title-input'), 'Earlier draft')
}

// This is the on-disk format from before Remixes stopped using the Google handoff store.
export async function seedLegacyHandoff(
  page: Page,
  record: {
    intent: 'remix' | 'owner_remix'
    bytes: number[]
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
