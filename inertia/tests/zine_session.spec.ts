import { test } from '@japa/runner'
import type { ImageElement, TextElement, ZineElementDraft } from '../types/zine.js'
import { createZineRuntime } from '../session/zine_runtime.js'
import { FakeHostAdapter } from '../session/adapters/fake_host_adapter.js'
import { FakeMediaAdapter } from '../session/adapters/fake_media_adapter.js'
import { InMemoryCloudZineAdapter } from '../session/adapters/in_memory_cloud_zine_adapter.js'
import { InMemoryDraftStorageAdapter } from '../session/adapters/in_memory_draft_storage_adapter.js'
import { draftOwner } from '../session/ports/draft_storage_port.js'

function createTextDraft(text: string): ZineElementDraft {
  return {
    type: 'text',
    text,
    x: 40,
    y: 40,
    width: 300,
    height: 80,
    rotation: 0,
    opacity: 1,
    fontFamily: 'Anton',
    fontSize: 48,
    fontStyle: 'normal',
    fill: '#0b0a09',
    align: 'left',
    lineHeight: 1.2,
  }
}

function createImageDraft(src: string): ZineElementDraft {
  return {
    type: 'image',
    src,
    fileName: 'photo.png',
    x: 0,
    y: 0,
    width: 500,
    height: 500,
    rotation: 0,
    opacity: 1,
    naturalWidth: 800,
    naturalHeight: 800,
  }
}

function createHarness(options?: {
  maxZines?: number
  maxAssetBytes?: number
  canUpgrade?: boolean
}) {
  const host = new FakeHostAdapter()
  const media = new FakeMediaAdapter()
  const cloud = new InMemoryCloudZineAdapter({
    maxZines: options?.maxZines,
    maxAssetBytes: options?.maxAssetBytes,
    canUpgrade: options?.canUpgrade,
  })
  const storage = new InMemoryDraftStorageAdapter({
    now: () => host.now(),
    createBlobUrl: (blob) => media.createObjectUrl(blob),
  })
  const events: Array<{ event: string; properties?: Record<string, unknown> }> = []
  const analytics = {
    track(event: string, properties?: Record<string, unknown>) {
      events.push({ event, properties })
    },
  }
  const runtime = createZineRuntime({ cloud, storage, media, host, analytics })
  return { runtime, cloud, storage, media, host, events }
}

test.group('ZineSession | undo, gestures, replace-undo & blob lifetime', () => {
  test('ignores selection and document meta in canvas undo, coalesces slider gestures, and absorbs font refits', async ({
    assert,
  }) => {
    const { runtime } = createHarness()
    const session = runtime.openSession({ locale: 'en', isDefaultLocale: true })
    await session.mount()

    const [textId] = session.doc.addElements([createTextDraft('First')])
    assert.isTrue(session.snapshot.history.canUndo)

    // Meta and selection changes must neither push nor be rewound by canvas undo.
    session.doc.setMeta({ title: 'Issue 1', exportGuides: false, exportSafeMargins: false })
    session.doc.selectElement(null)

    // Slider gesture coalesces 3 intermediate updates into 1 undo step.
    session.history.beginGesture()
    session.doc.updateElement(textId, { opacity: 0.7 })
    session.doc.updateElement(textId, { opacity: 0.5 })
    session.doc.updateElement(textId, { opacity: 0.3 })
    assert.isFalse(session.snapshot.history.canUndo)
    assert.isFalse(session.history.undo())
    session.history.endGesture()

    // Async webfont height refit amends latest frame without creating an extra undo step.
    session.doc.adjustTextHeight(textId, 140)
    assert.equal(session.snapshot.document.elements[textId].height, 140)

    // One undo jumps straight back to opacity 1, preserving title and export preferences.
    assert.isTrue(session.history.undo())
    assert.equal(session.snapshot.document.elements[textId].opacity, 1)
    assert.equal(session.snapshot.document.meta.title, 'Issue 1')
    assert.isFalse(session.snapshot.document.exportGuides)
    assert.isFalse(session.snapshot.document.exportSafeMargins)

    // Redo restores opacity 0.3 with its amended height.
    assert.isTrue(session.history.redo())
    assert.equal(session.snapshot.document.elements[textId].opacity, 0.3)
    assert.equal(session.snapshot.document.elements[textId].height, 140)

    runtime.dispose()
  })

  test('retains blob URLs across delete, undo, export lease, and rewrites history in place on cloud save', async ({
    assert,
  }) => {
    const { runtime, media, storage, host, cloud } = createHarness()
    storage.setActiveOwner(draftOwner(42))
    const session = runtime.openSession({ userId: 42, locale: 'en', isDefaultLocale: true })
    await session.mount()

    const blobUrl = media.createTrackedBlobUrl(new Uint8Array([1, 2, 3, 4]))
    const [imgId] = session.doc.addElements([createImageDraft(blobUrl)])
    const [textId] = session.doc.addElements([createTextDraft('Cover')])

    // Deleting image must NOT revoke blob URL while undo history references it.
    session.doc.deleteElement(imgId)
    assert.isFalse(media.isRevoked(blobUrl))

    // Undo restores image; blob URL stays live.
    session.history.undo()
    assert.equal((session.snapshot.document.elements[imgId] as ImageElement).src, blobUrl)
    assert.isFalse(media.isRevoked(blobUrl))

    // Acquire an async export lease while saving to cloud so blob revocation waits until export ends.
    let finishExport!: () => void
    const exportPromise = session.withRetainedSnapshot(async (snapshot) => {
      assert.equal((snapshot.elements[imgId] as ImageElement).src, blobUrl)
      await new Promise<void>((resolve) => {
        finishExport = resolve
      })
    })

    // Cloud save uploads asset once and rewrites blob URL in live state AND history.
    const saved = await session.sync.saveToCloud()
    assert.isTrue(saved)
    assert.equal(cloud.uploadCount, 1)
    assert.equal(host.lastReplacedUrl, '/zines/1/edit')

    const rewrittenSrc = (session.snapshot.document.elements[imgId] as ImageElement).src
    assert.match(rewrittenSrc, /^\/zines\/1\/assets\/[a-f0-9]+$/)
    // Blob URL is still retained by the in-flight export lease.
    assert.isFalse(media.isRevoked(blobUrl))

    // Undo rewinds the text edit (not a bogus URL-rewrite step) and still points to the cloud URL.
    session.doc.updateElement(textId, { text: 'Cover v2' })
    assert.isTrue(session.history.undo())
    assert.equal((session.snapshot.document.elements[textId] as TextElement).text, 'Cover')
    assert.equal((session.snapshot.document.elements[imgId] as ImageElement).src, rewrittenSrc)

    // Releasing the export lease finally revokes the replaced blob URL.
    finishExport()
    await exportPromise
    assert.isTrue(media.isRevoked(blobUrl))

    runtime.dispose()
  })

  test('supports unified replace-undo for discard and blocks canvas undo across replacements', async ({
    assert,
  }) => {
    const { runtime, media } = createHarness()
    const session = runtime.openSession({ locale: 'en', isDefaultLocale: true })
    await session.mount()

    const blobUrl = media.createTrackedBlobUrl(new Uint8Array([9, 9, 9]))
    const [imgId] = session.doc.addElements([createImageDraft(blobUrl)])
    session.doc.setMeta({ title: 'My Zine', previewGuides: false })

    // Discard to blank keeps blob alive in discard replace-undo slot.
    session.doc.discardToBlank({ undoLabel: 'New fanzine' })
    assert.equal(session.snapshot.document.elementCount, 0)
    assert.equal(session.snapshot.history.replaceUndo?.kind, 'discard')
    assert.isFalse(media.isRevoked(blobUrl))

    // history.undo() restores the discarded draft including previewGuides.
    assert.isTrue(session.history.undo())
    assert.isDefined(session.snapshot.document.elements[imgId])
    assert.isFalse(session.snapshot.document.previewGuides)
    assert.isNull(session.snapshot.history.replaceUndo)

    // Replacing again with a new document resets canvas undo so undo never crosses the boundary.
    session.doc.replaceDocument(
      {
        documentMeta: { title: 'Imported', createdAt: null },
        exportGuides: true,
        exportSafeMargins: true,
        elements: {},
        pageElementIds: {
          'front-cover': [],
          'p1': [],
          'p2': [],
          'p3': [],
          'p4': [],
          'p5': [],
          'p6': [],
          'back-cover': [],
        },
        pageStyles: {
          'front-cover': { backgroundColor: '#ffffff', texture: 'none' },
          'p1': { backgroundColor: '#ffffff', texture: 'none' },
          'p2': { backgroundColor: '#ffffff', texture: 'none' },
          'p3': { backgroundColor: '#ffffff', texture: 'none' },
          'p4': { backgroundColor: '#ffffff', texture: 'none' },
          'p5': { backgroundColor: '#ffffff', texture: 'none' },
          'p6': { backgroundColor: '#ffffff', texture: 'none' },
          'back-cover': { backgroundColor: '#ffffff', texture: 'none' },
        },
      },
      { undoable: { kind: 'file', label: 'imported.fanzine' } }
    )
    assert.isFalse(session.snapshot.history.canUndo)
    assert.equal(session.snapshot.history.replaceUndo?.kind, 'file')
    assert.isFalse(media.isRevoked(blobUrl))

    // Explicit dismiss releases the old blob URL once any in-flight local write finishes.
    session.history.dismissReplaced()
    await session.sync.flushLocalWrites()
    assert.isTrue(media.isRevoked(blobUrl))

    runtime.dispose()
  })
})

test.group('ZineSession | pending text, local draft safety & cloud sync', () => {
  test('folds uncommitted text into local draft writes, marks cloud dirty, and auto-flushes on save', async ({
    assert,
  }) => {
    const { runtime, storage } = createHarness()
    storage.setActiveOwner(draftOwner(42))
    const session = runtime.openSession({ userId: 42, locale: 'en', isDefaultLocale: true })
    await session.mount()

    const [textId] = session.doc.addElements([createTextDraft('Draft')])
    await session.sync.saveToCloud()
    assert.equal(session.snapshot.cloud.saveStatus, 'saved')

    // Start typing inline text without committing yet.
    assert.isTrue(session.doc.textEdit.begin(textId))
    session.doc.textEdit.update('Live headline', 120)
    assert.equal(session.snapshot.cloud.saveStatus, 'dirty')
    assert.isTrue(session.snapshot.hasUnsavedChanges)
    assert.equal((session.snapshot.document.elements[textId] as TextElement).text, 'Draft')

    // Explicit save flushes pending text automatically before uploading.
    assert.isTrue(await session.sync.saveToCloud())
    assert.isNull(session.snapshot.textEdit)
    assert.equal((session.snapshot.document.elements[textId] as TextElement).text, 'Live headline')
    assert.equal(session.snapshot.cloud.saveStatus, 'saved')

    // Committing whitespace-only text removes the element.
    session.doc.textEdit.begin(textId)
    session.doc.textEdit.update('   ', 80)
    session.doc.selectPage('p1')
    assert.isUndefined(session.snapshot.document.elements[textId])

    runtime.dispose()
  })

  test('never overwrites an unavailable local slot and halts writes on multi-tab revision conflict', async ({
    assert,
  }) => {
    const { runtime, storage } = createHarness()
    storage.failNextRead()
    const unavailableSession = runtime.openSession({ locale: 'en', isDefaultLocale: true })
    await unavailableSession.mount()
    assert.equal(unavailableSession.snapshot.local.status, 'unavailable')

    unavailableSession.doc.addElements([createTextDraft('Should not clobber')])
    await unavailableSession.sync.flushLocalWrites()
    assert.isUndefined(storage.peekLocal('guest'))
    unavailableSession.dispose()

    // Multi-tab revision conflict
    const session = runtime.openSession({ locale: 'en', isDefaultLocale: true })
    await session.mount()
    session.doc.addElements([createTextDraft('Tab 1')])
    await session.sync.flushLocalWrites()
    assert.equal(session.snapshot.local.status, 'saved')

    storage.bumpRevision('guest')
    session.doc.setMeta({ title: 'Stale write' })
    await session.sync.flushLocalWrites()
    assert.equal(session.snapshot.local.status, 'conflict')

    runtime.dispose()
  })

  test('keeps local draft active through mid-save edits and retires only after follow-up save settles', async ({
    assert,
  }) => {
    const { runtime, storage, cloud } = createHarness()
    storage.setActiveOwner(draftOwner(7))
    const session = runtime.openSession({ userId: 7, locale: 'en', isDefaultLocale: true })
    await session.mount()

    session.doc.addElements([createTextDraft('Initial')])
    await session.sync.flushLocalWrites()
    assert.isDefined(storage.peekLocal('user:7')?.snapshot)

    // Hold initial cloud create until createZine actually reaches the gate, then edit mid-save.
    const createGate = cloud.pauseNextSave()
    const savePromise = session.sync.saveToCloud()
    await createGate.reached
    session.doc.setMeta({ title: 'Edited mid-save' })
    createGate.release()

    assert.isTrue(await savePromise)
    assert.equal(cloud.createCount, 1)
    assert.equal(cloud.updateCount, 1)
    assert.equal(session.snapshot.cloud.version, 2)
    assert.equal(session.snapshot.cloud.saveStatus, 'saved')
    assert.isFalse(session.snapshot.local.active)
    assert.isUndefined(storage.peekLocal('user:7')?.snapshot)

    runtime.dispose()
  })

  test('handles debounced autosave, cover-only re-renders, 409 conflicts, quotas, detachment, and publishing', async ({
    assert,
  }) => {
    const { runtime, storage, cloud, media, host } = createHarness({ maxZines: 1 })
    storage.setActiveOwner(draftOwner(9))
    const session = runtime.openSession({ userId: 9, locale: 'en', isDefaultLocale: true })
    await session.mount()

    session.doc.addElements([createTextDraft('Cover')], { pageId: 'front-cover' })
    assert.isTrue(await session.sync.saveToCloud())
    assert.equal(media.coverRenderCount, 1)

    // Editing inner page p1 debounces 2.5s autosave and does NOT re-render cover.
    session.doc.addElements([createTextDraft('Page 1')], { pageId: 'p1' })
    assert.equal(session.snapshot.cloud.saveStatus, 'dirty')
    assert.equal(host.activeTimerCount, 1)
    host.advanceTime(2500)
    await new Promise((resolve) => setTimeout(resolve, 0))
    assert.equal(cloud.updateCount, 1)
    assert.equal(media.coverRenderCount, 1)

    // Editing front-cover DOES re-render cover on visibility-hidden flush.
    session.doc.addElements([createTextDraft('Subtitle')], { pageId: 'front-cover' })
    session.handleVisibilityHidden()
    await new Promise((resolve) => setTimeout(resolve, 0))
    assert.equal(media.coverRenderCount, 2)

    // Publish and verify hasUnpublishedChanges flips after a later save.
    const published = await session.sync.publish({
      title: 'Issue 1',
      description: 'Notes',
      authorName: 'Ana',
      allowDownloadFanzine: true,
      fallbackTitle: 'Untitled',
      ogBadgeText: 'fanzines.app',
    })
    assert.isTrue(published.ok)
    assert.isFalse(session.snapshot.cloud.hasUnpublishedChanges)

    session.doc.setMeta({ title: 'Issue 1 revised' })
    assert.isTrue(await session.sync.saveToCloud())
    assert.isTrue(session.snapshot.cloud.hasUnpublishedChanges)

    const unpub = await session.sync.unpublish()
    assert.isTrue(unpub.ok)
    assert.isFalse(session.snapshot.cloud.publication?.isPubliclyReadable)

    // 409 conflict pauses autosave; quota error on Save as Copy surfaces canUpgrade.
    cloud.bumpServerVersion(1)
    session.doc.setMeta({ title: 'Conflicting title' })
    assert.isFalse(await session.sync.saveToCloud())
    assert.equal(session.snapshot.cloud.saveStatus, 'conflict')
    assert.equal(session.snapshot.cloud.conflictInfo?.currentVersion, 5)

    // Save as Copy hits maxZines=1 quota first, then succeeds after quota lift via retryCloudSave.
    assert.isFalse(await session.sync.saveToCloud({ forceNew: true }))
    assert.equal(session.snapshot.cloud.failedSave?.quota, 'drafts')
    assert.isTrue(session.snapshot.cloud.failedSave?.canUpgrade)
    assert.isTrue(session.snapshot.cloud.failedSave?.asCopy)

    cloud.setLimits({ maxZines: 5 })
    assert.isTrue(await session.sync.retryCloudSave())
    assert.equal(session.snapshot.cloud.zineId, 2)
    assert.isNull(session.snapshot.cloud.conflictInfo)

    // Cloud drafts refuse in-place discardToBlank so they are never orphaned from persistence.
    assert.isFalse(session.doc.discardToBlank())
    assert.equal(session.snapshot.cloud.zineId, 2)

    session.dispose()
    assert.equal(host.activeTimerCount, 0)

    // Local document replacement mid-create truly pauses in flight and detaches stale response.
    const localSession = runtime.openSession({ userId: 9, locale: 'en', isDefaultLocale: true })
    await localSession.mount()
    localSession.doc.addElements([createTextDraft('Before replace')])
    const createGate = cloud.pauseNextSave()
    const staleCreate = localSession.sync.saveToCloud()
    await createGate.reached
    assert.isTrue(localSession.doc.discardToBlank())
    createGate.release()
    assert.isFalse(await staleCreate)
    assert.isNull(localSession.snapshot.cloud.zineId)

    localSession.dispose()
    assert.equal(host.activeTimerCount, 0)
  })

  test('handles guest sign-in handoff, protects signed-in local draft on failed handoff, and supports legacy/remix handoffs', async ({
    assert,
  }) => {
    const { runtime, storage, cloud, media, host } = createHarness()

    // 1. Guest creates a draft and triggers publish sign-in handoff.
    const guestSession = runtime.openSession({ locale: 'en', isDefaultLocale: true })
    await guestSession.mount()
    guestSession.doc.addElements([createTextDraft('Guest zine')])
    await guestSession.sync.flushLocalWrites()
    assert.isTrue(await guestSession.sync.prepareGuestHandoff('publish'))
    assert.deepEqual(host.signInRedirects, ['en'])
    assert.isNotNull(storage.peekHandoff())
    guestSession.dispose()

    // 2. Signed-in user returns with editorSignIn=true -> auto-creates cloud draft, opens Share, retires guest draft.
    storage.setActiveOwner(draftOwner(12))
    const signedIn = runtime.openSession({ userId: 12, locale: 'en', isDefaultLocale: true })
    const boot = await signedIn.mount({ editorSignIn: true })
    assert.equal(boot.origin, 'handoff')
    assert.isTrue(boot.openShareModal)
    assert.equal(signedIn.snapshot.cloud.zineId, 1)
    assert.isNull(storage.peekHandoff())
    assert.isUndefined(storage.peekLocal('guest')?.snapshot)
    signedIn.dispose()

    // 3. Failed handoff save must NEVER overwrite signed-in user's own local draft.
    const existingLocal = {
      elements: {},
      pageElementIds: {
        'front-cover': [],
        'p1': [],
        'p2': [],
        'p3': [],
        'p4': [],
        'p5': [],
        'p6': [],
        'back-cover': [],
      },
      pageStyles: {
        'front-cover': { backgroundColor: '#ffffff', texture: 'none' as const },
        'p1': { backgroundColor: '#ffffff', texture: 'none' as const },
        'p2': { backgroundColor: '#ffffff', texture: 'none' as const },
        'p3': { backgroundColor: '#ffffff', texture: 'none' as const },
        'p4': { backgroundColor: '#ffffff', texture: 'none' as const },
        'p5': { backgroundColor: '#ffffff', texture: 'none' as const },
        'p6': { backgroundColor: '#ffffff', texture: 'none' as const },
        'back-cover': { backgroundColor: '#ffffff', texture: 'none' as const },
      },
      selectedPageId: 'front-cover' as const,
      exportGuides: true,
      exportSafeMargins: true,
      documentMeta: { title: 'Keep Me Safe', createdAt: null },
    }
    storage.seedLocal('user:12', existingLocal)
    const packed = await media.packFanzine({
      ...existingLocal,
      selectedElementId: null,
      previewGuides: true,
      documentMeta: { title: 'Guest Handoff', createdAt: null },
    })
    await storage.saveHandoff(packed.bytes, 'save')
    cloud.setLimits({ maxZines: 1 }) // already have 1 zine -> quota failure

    const failedReturn = runtime.openSession({ userId: 12, locale: 'en', isDefaultLocale: true })
    await failedReturn.mount({ editorSignIn: true })
    assert.equal(failedReturn.snapshot.cloud.failedSave?.quota, 'drafts')
    assert.isFalse(failedReturn.snapshot.local.active)
    assert.isTrue(failedReturn.snapshot.hasUnsavedChanges)
    failedReturn.doc.setMeta({ title: 'Edited after failed handoff' })
    assert.isTrue(failedReturn.snapshot.hasUnsavedChanges)
    assert.equal(storage.peekLocal('user:12')?.snapshot?.documentMeta.title, 'Keep Me Safe')
    failedReturn.dispose()

    // 4. Legacy 'pending' handoff downloads recovery.fanzine and never auto-uploads.
    await storage.clearHandoff()
    storage.seedLegacyHandoff(packed.bytes, 'save')
    host.setConfirmAnswer('legacy_handoff', true)
    const legacySession = runtime.openSession({ locale: 'en', isDefaultLocale: true })
    await legacySession.mount()
    assert.equal(media.downloads.at(-1)?.filename, 'recovery.fanzine')
    assert.isNull(legacySession.snapshot.cloud.zineId)
    legacySession.dispose()

    // 5. Runtime account switch clears handoff and disposes active session.
    await runtime.stageRemixHandoff(
      { ...existingLocal, selectedElementId: null, previewGuides: true },
      { isOwner: false, locale: 'en' }
    )
    assert.isNotNull(storage.peekHandoff())
    await runtime.syncAccount(null, 12)
    assert.isNull(storage.peekHandoff())

    runtime.dispose()
  })
})

test.group('ZineSession | review regression coverage', () => {
  test('repacks guest handoff edited mid-pack so newer edits are never lost or deleted', async ({
    assert,
  }) => {
    const { runtime, storage, media, cloud } = createHarness()
    const guest = runtime.openSession({ locale: 'en', isDefaultLocale: true })
    await guest.mount()
    guest.doc.addElements([createTextDraft('Draft body')])
    guest.doc.setMeta({ title: 'older' })
    await guest.sync.flushLocalWrites()

    const packGate = media.pauseNextPack()
    const handoffPromise = guest.sync.prepareGuestHandoff('save')
    await packGate.reached
    guest.doc.setMeta({ title: 'newer' })
    await guest.sync.flushLocalWrites()
    packGate.release()

    assert.isTrue(await handoffPromise)
    guest.dispose()

    storage.setActiveOwner(draftOwner(5))
    const signedIn = runtime.openSession({ userId: 5, locale: 'en', isDefaultLocale: true })
    const boot = await signedIn.mount({ editorSignIn: true })
    assert.equal(boot.origin, 'handoff')
    assert.equal(cloud.zines.get(1)?.title, 'newer')
    assert.isUndefined(storage.peekLocal('guest')?.snapshot)

    runtime.dispose()
  })

  test('disposes active guest session on guest-to-signed-in transition without overwriting user draft', async ({
    assert,
  }) => {
    const { runtime, storage, media } = createHarness()
    const blankStyles = {
      'front-cover': { backgroundColor: '#ffffff', texture: 'none' as const },
      'p1': { backgroundColor: '#ffffff', texture: 'none' as const },
      'p2': { backgroundColor: '#ffffff', texture: 'none' as const },
      'p3': { backgroundColor: '#ffffff', texture: 'none' as const },
      'p4': { backgroundColor: '#ffffff', texture: 'none' as const },
      'p5': { backgroundColor: '#ffffff', texture: 'none' as const },
      'p6': { backgroundColor: '#ffffff', texture: 'none' as const },
      'back-cover': { backgroundColor: '#ffffff', texture: 'none' as const },
    }
    const emptyPages = {
      'front-cover': [],
      'p1': [],
      'p2': [],
      'p3': [],
      'p4': [],
      'p5': [],
      'p6': [],
      'back-cover': [],
    }
    storage.seedLocal(
      'user:1',
      {
        elements: {},
        pageElementIds: emptyPages,
        pageStyles: blankStyles,
        selectedPageId: 'front-cover',
        exportGuides: true,
        exportSafeMargins: true,
        documentMeta: { title: 'User 1 Draft', createdAt: null },
      },
      [],
      1
    )

    const guest = runtime.openSession({ locale: 'en', isDefaultLocale: true })
    await guest.mount()
    guest.doc.setMeta({ title: 'Guest Draft' })
    await guest.sync.flushLocalWrites()
    assert.equal(storage.peekLocal('guest')?.revision, 1)

    const packed = await media.packFanzine({
      elements: {},
      pageElementIds: emptyPages,
      pageStyles: blankStyles,
      selectedPageId: 'front-cover',
      selectedElementId: null,
      previewGuides: true,
      exportGuides: true,
      exportSafeMargins: true,
      documentMeta: { title: 'Guest Draft', createdAt: null },
    })
    await storage.saveHandoff(packed.bytes, 'save', 1)

    // Guest -> User 1 transition must dispose guest session and preserve both user:1 draft and handoff.
    storage.setActiveOwner('user:1')
    await runtime.syncAccount(1, null)
    assert.isTrue(guest.snapshot.disposed)
    assert.isNotNull(storage.peekHandoff())

    guest.doc.setMeta({ title: 'Stale Guest Write' })
    await guest.sync.flushLocalWrites()
    assert.equal(storage.peekLocal('user:1')?.snapshot?.documentMeta.title, 'User 1 Draft')

    runtime.dispose()
  })

  test('preserves cloud persistence when replacing a cloud document', async ({ assert }) => {
    const { runtime, storage, cloud, host } = createHarness()
    storage.setActiveOwner(draftOwner(8))
    const session = runtime.openSession({ userId: 8, locale: 'en', isDefaultLocale: true })
    await session.mount()

    session.doc.addElements([createTextDraft('Original cloud text')])
    assert.isTrue(await session.sync.saveToCloud())
    assert.equal(session.snapshot.cloud.zineId, 1)

    session.doc.replaceDocument(
      {
        documentMeta: { title: 'Imported Replacement', createdAt: null },
        exportGuides: true,
        exportSafeMargins: true,
        elements: {},
        pageElementIds: {
          'front-cover': [],
          'p1': [],
          'p2': [],
          'p3': [],
          'p4': [],
          'p5': [],
          'p6': [],
          'back-cover': [],
        },
        pageStyles: {
          'front-cover': { backgroundColor: '#f4f0e8', texture: 'none' },
          'p1': { backgroundColor: '#ffffff', texture: 'none' },
          'p2': { backgroundColor: '#ffffff', texture: 'none' },
          'p3': { backgroundColor: '#ffffff', texture: 'none' },
          'p4': { backgroundColor: '#ffffff', texture: 'none' },
          'p5': { backgroundColor: '#ffffff', texture: 'none' },
          'p6': { backgroundColor: '#ffffff', texture: 'none' },
          'back-cover': { backgroundColor: '#ffffff', texture: 'none' },
        },
      },
      { undoable: { kind: 'file', label: 'replacement.fanzine' } }
    )

    assert.equal(session.snapshot.cloud.zineId, 1)
    assert.isTrue(session.snapshot.hasUnsavedChanges)
    assert.equal(session.snapshot.cloud.saveStatus, 'dirty')

    host.advanceTime(2500)
    await new Promise((resolve) => setTimeout(resolve, 0))
    assert.equal(cloud.zines.get(1)?.title, 'Imported Replacement')
    assert.equal(session.snapshot.cloud.saveStatus, 'saved')

    runtime.dispose()
  })

  test('ignores delayed publish/unpublish responses after context detachment and blocks overlap', async ({
    assert,
  }) => {
    const { runtime, storage, cloud } = createHarness()
    storage.setActiveOwner(draftOwner(15))
    const session = runtime.openSession({ userId: 15, locale: 'en', isDefaultLocale: true })
    await session.mount()

    session.doc.addElements([createTextDraft('Draft 1')])
    assert.isTrue(await session.sync.saveToCloud())

    const pubGate = cloud.pauseNextPublish()
    const pubPromise = session.sync.publish({
      title: 'Draft 1',
      description: '',
      authorName: 'Ana',
      allowDownloadFanzine: true,
      fallbackTitle: 'Untitled',
      ogBadgeText: 'fanzines.app',
    })
    await pubGate.reached

    // Concurrent unpublish while publish is in flight is rejected.
    const overlapUnpub = await session.sync.unpublish()
    assert.isFalse(overlapUnpub.ok)

    // Hydrate a second zine while publish for zine 1 is still in flight.
    session.sync.hydrateCloudZine({
      id: 2,
      title: 'Draft 2',
      displayTitle: 'Draft 2',
      format: 'mini-8',
      paperSize: 'a4',
      locale: 'en',
      version: 1,
      elementCount: 0,
      filledPageCount: 0,
      coverUrl: null,
      hasUnpublishedChanges: false,
      createdAt: { raw: '2026-12-14T20:00:00Z', formatted: 'Dec 14' },
      updatedAt: { raw: '2026-12-14T20:00:00Z', formatted: 'Dec 14' },
      publication: null,
      permissions: { update: true, delete: true, publish: true },
      document: {
        schemaVersion: 1,
        format: 'mini-8',
        paperSize: 'a4',
        pageUnits: { width: 1000, height: 1414.14 },
        metadata: {
          title: 'Draft 2',
          locale: 'en',
          createdAt: '2026-12-14T20:00:00Z',
          updatedAt: '2026-12-14T20:00:00Z',
        },
        print: { guides: true, safeMargins: true },
        pages: [],
        assets: {},
      },
      assetUrls: {},
      signedAssetUrls: {},
    })

    pubGate.release()
    const pubResult = await pubPromise
    assert.isFalse(pubResult.ok)
    assert.equal(session.snapshot.cloud.zineId, 2)
    assert.isNull(session.snapshot.cloud.publication)

    runtime.dispose()
  })

  test('keeps blob URLs alive through dispose() until active export leases release', async ({
    assert,
  }) => {
    const { runtime, media } = createHarness()
    const session = runtime.openSession({ locale: 'en', isDefaultLocale: true })
    await session.mount()

    const blobUrl = media.createTrackedBlobUrl(new Uint8Array([5, 6, 7]))
    session.doc.addElements([createImageDraft(blobUrl)])

    let releaseExport!: () => void
    const exportPromise = session.withRetainedSnapshot(async () => {
      await new Promise<void>((resolve) => {
        releaseExport = resolve
      })
    })

    session.dispose()
    assert.isFalse(media.isRevoked(blobUrl))

    releaseExport()
    await exportPromise
    assert.isTrue(media.isRevoked(blobUrl))

    runtime.dispose()
  })

  test('omits uploadSession when UUID generation is unavailable and shares runtime content tracking', async ({
    assert,
  }) => {
    const { runtime, cloud, media, storage, host } = createHarness()
    storage.setActiveOwner(draftOwner(20))
    host.setUuidEnabled(false)

    const observedContent: boolean[] = []
    runtime.subscribeContent((has) => observedContent.push(has))

    const session = runtime.openSession(
      { userId: 20, locale: 'en', isDefaultLocale: true },
      { host }
    )
    await session.mount()
    assert.isFalse(runtime.hasActiveContent)

    const blobUrl = media.createTrackedBlobUrl(new Uint8Array([7, 8, 9]))
    session.doc.addElements([createImageDraft(blobUrl)])
    assert.isTrue(runtime.hasActiveContent)

    assert.isTrue(await session.sync.saveToCloud())
    assert.isUndefined(cloud.lastUploadSession)

    session.dispose()
    assert.isFalse(runtime.hasActiveContent)
    assert.deepEqual(observedContent, [true, false])

    runtime.dispose()
  })
})
