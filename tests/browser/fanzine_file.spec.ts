import { createHash } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from '@japa/runner'
import { discardLocalDraft } from '#tests/helpers/draft_backup'
import app from '@adonisjs/core/services/app'
import {
  createMinimalFanzineArchiveBytes,
  inspectFanzineArchive,
} from '#tests/helpers/fanzine_inspect'
import { inspectPdf } from '#tests/helpers/pdf_inspect'

test.group('Fanzines .fanzine export and import', () => {
  test('exports the original photo after the selected file disappears', async ({
    visit,
    route,
    assert,
    cleanup,
  }) => {
    const dir = mkdtempSync(join(tmpdir(), 'fanzine-photo-'))
    cleanup(() => rmSync(dir, { recursive: true, force: true }))
    const file = join(dir, 'photo.png')
    const bytes = readFileSync(app.makePath('tests/fixtures/blue-600x300.png'))
    writeFileSync(file, bytes)
    const page = await visit(route('localized.editor', { locale: 'en' }))
    await page.setViewportSize({ width: 1440, height: 900 })
    const [chooser] = await Promise.all([
      page.waitForEvent('filechooser'),
      page.getByRole('button', { name: 'Choose photos', exact: true }).click(),
    ])
    await chooser.setFiles(file)
    await page.assertText(page.getByTestId('local-save-status'), 'Saved in this browser')
    rmSync(file)

    await page.getByTestId('editor-file-menu').click()
    const [download] = await Promise.all([
      page.waitForEvent('download', { timeout: 10000 }),
      page.getByRole('menuitem', { name: 'Save .fanzine', exact: true }).click(),
    ])
    const archive = inspectFanzineArchive(await download.path())
    assert.isTrue(archive.allHashesValid)
    assert.deepEqual(archive.assetPaths, [
      `assets/${createHash('sha256').update(bytes).digest('hex')}.png`,
    ])
  })

  test('keeps the photo in an in-flight export when the user undoes its insertion and edits again', async ({
    browserContext,
    visit,
    route,
    assert,
  }) => {
    await browserContext.route('**/sw.js*', (request) => request.abort())
    const page = await visit(`${route('localized.editor', { locale: 'en' })}?template=photo-zine`)
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.assertVisible(page.getByText('8 of 8 pages', { exact: true }))
    await page.getByTestId('page-tile-p1').click()
    const photo = app.makePath('tests/fixtures/blue-600x300.png')
    const [chooser] = await Promise.all([
      page.waitForEvent('filechooser'),
      page.getByRole('button', { name: 'Image', exact: true }).click(),
    ])
    await chooser.setFiles(photo)
    await page.assertVisible(page.getByText('blue-600x300.png', { exact: true }))
    await page.assertText(page.getByTestId('local-save-status'), 'Saved in this browser')

    const cover = '**/images/templates/photo-sunlit.webp'
    const resume = Promise.withResolvers<void>()
    await page.route(
      cover,
      async (request) => {
        await resume.promise
        await request.continue()
      },
      { times: 1 }
    )
    await page.getByTestId('editor-file-menu').click()
    await Promise.all([
      page.waitForRequest(cover, { timeout: 10000 }),
      page.getByRole('menuitem', { name: 'Save .fanzine', exact: true }).click(),
    ])
    let downloaded
    try {
      await page.keyboard.press('Control+z')
      await page.assertNotDisabled(page.getByRole('button', { name: 'Redo', exact: true }))
      await page.getByRole('button', { name: 'Shape', exact: true }).click()
      await page.getByRole('menuitem', { name: 'Circle', exact: true }).click()
      await page.assertDisabled(page.getByRole('button', { name: 'Redo', exact: true }))
      downloaded = page.waitForEvent('download', { timeout: 15000 })
    } finally {
      resume.resolve()
    }
    const download = await downloaded
    const archive = inspectFanzineArchive(await download.path())
    const hash = createHash('sha256').update(readFileSync(photo)).digest('hex')
    assert.include(archive.assetPaths, `assets/${hash}.png`)
    assert.isTrue(archive.allHashesValid)
  })

  test('exports a self-contained .fanzine archive with bundled starter assets, uploaded images, and cover preview', async ({
    visit,
    route,
    assert,
    cleanup,
  }) => {
    const tempDir = mkdtempSync(join(tmpdir(), 'fanzine-export-'))
    cleanup(() => rmSync(tempDir, { recursive: true, force: true }))

    const page = await visit(route('localized.editor', { locale: 'en' }))
    await page.setViewportSize({ width: 1440, height: 900 })

    await page.getByRole('button', { name: 'Templates', exact: true }).click()
    await page.getByRole('button', { name: 'Start with Photo zine', exact: true }).click()
    await page.assertVisible(page.getByText('8 of 8 pages', { exact: true }))

    await page
      .getByTestId('image-file-input')
      .setInputFiles(app.makePath('tests/fixtures/blue-600x300.png'))

    await page.getByTestId('editor-file-menu').click()
    const downloadPromise = page.waitForEvent('download')
    await page.getByRole('menuitem', { name: 'Save .fanzine', exact: true }).click()
    const download = await downloadPromise

    assert.equal(download.suggestedFilename(), 'fanzine.fanzine')
    const savedPath = join(tempDir, download.suggestedFilename())
    await download.saveAs(savedPath)

    const inspected = inspectFanzineArchive(savedPath)

    assert.isTrue(inspected.allCrcsValid)
    assert.isTrue(inspected.allHashesValid)
    assert.equal(inspected.manifest.containerVersion, 1)
    assert.equal(inspected.manifest.schemaVersion, 1)
    assert.equal(inspected.document.format, 'mini-8')
    assert.equal(inspected.document.paperSize, 'a4')
    assert.equal(inspected.document.pages.length, 8)
    assert.isAtLeast(inspected.assetPaths.length, 2)
    assert.isNotNull(inspected.previewPath)
  })

  test('reopens a saved .fanzine archive into an empty editor with original text and image intact', async ({
    visit,
    route,
    assert,
    cleanup,
  }) => {
    const tempDir = mkdtempSync(join(tmpdir(), 'fanzine-roundtrip-'))
    cleanup(() => rmSync(tempDir, { recursive: true, force: true }))

    const page = await visit(route('localized.editor', { locale: 'en' }))
    await page.setViewportSize({ width: 1440, height: 900 })

    // Author distinctive text on the front cover.
    await page.getByRole('button', { name: 'Text', exact: true }).click()
    const textInput = page.getByLabel('Edit the zine text', { exact: true })
    await page.assertVisible(textInput)
    await textInput.fill('Midnight Risograph #42')
    await textInput.press('Control+Enter')
    await page.assertNotVisible(textInput)

    // Author a centered image-filled rectangle with Risograph blue filter on page 1.
    await page.getByTestId('page-tile-p1').click()
    await page.getByRole('button', { name: 'Shape', exact: true }).click()
    await page.getByRole('menuitem', { name: 'Rectangle', exact: true }).click()

    const fillChooserPromise = page.waitForEvent('filechooser')
    await page.getByRole('button', { name: 'Fill with image', exact: true }).click()
    const fillChooser = await fillChooserPromise
    await fillChooser.setFiles(app.makePath('tests/fixtures/blue-600x300.png'))
    await page.assertVisible(page.getByText('blue-600x300.png', { exact: true }))

    await page
      .getByRole('radiogroup', { name: 'Image filter', exact: true })
      .getByRole('radio', { name: 'Risograph', exact: true })
      .click({ force: true })
    await page
      .getByRole('radiogroup', { name: 'Risograph ink color', exact: true })
      .getByRole('radio', { name: 'Riso blue', exact: true })
      .click({ force: true })

    // Export .fanzine and reset the editor to an empty state.
    await page.getByTestId('editor-file-menu').click()
    const downloadPromise = page.waitForEvent('download')
    await page.getByRole('menuitem', { name: 'Save .fanzine', exact: true }).click()
    const download = await downloadPromise
    const savedPath = join(tempDir, download.suggestedFilename())
    await download.saveAs(savedPath)

    await discardLocalDraft(page)
    await page.assertVisible(page.getByText('0 of 8 pages', { exact: true }))
    await page.assertVisible(page.getByRole('button', { name: 'Open .fanzine', exact: true }))

    // Re-import the archive into the empty editor and assert surviving text and image fill.
    await page.getByTestId('fanzine-file-input').setInputFiles(savedPath)
    await page.assertVisible(page.getByText('Opened fanzine.fanzine', { exact: true }))
    await page.assertVisible(page.getByText('2 of 8 pages', { exact: true }))

    await page.getByTestId('active-page').dblclick({ position: { x: 180, y: 125 } })
    const restoredText = page.getByLabel('Edit the zine text', { exact: true })
    await page.assertVisible(restoredText)
    assert.equal(await restoredText.inputValue(), 'Midnight Risograph #42')
    await restoredText.press('Escape')
    await page.assertNotVisible(restoredText)

    await page.getByTestId('page-tile-p1').click()
    await page.getByTestId('active-page').click()
    await page.assertVisible(
      page.getByTestId('inspector-breadcrumb').getByText('Rectangle', { exact: true })
    )
    await page.assertVisible(page.getByText('blue-600x300.png', { exact: true }))
    assert.isTrue(
      await page
        .getByRole('radiogroup', { name: 'Image filter', exact: true })
        .getByRole('radio', { name: 'Risograph', exact: true })
        .isChecked()
    )
    assert.isTrue(
      await page
        .getByRole('radiogroup', { name: 'Risograph ink color', exact: true })
        .getByRole('radio', { name: 'Riso blue', exact: true })
        .isChecked()
    )
  })

  test('downloads a printable A4 PDF after importing a .fanzine archive', async ({
    visit,
    route,
    assert,
    cleanup,
  }) => {
    const tempDir = mkdtempSync(join(tmpdir(), 'fanzine-pdf-'))
    cleanup(() => rmSync(tempDir, { recursive: true, force: true }))

    const fixturePath = join(tempDir, 'printable.fanzine')
    writeFileSync(
      fixturePath,
      Buffer.from(
        createMinimalFanzineArchiveBytes({ title: 'Printable Zine', coverText: 'Print Me' })
      )
    )

    const page = await visit(route('localized.editor', { locale: 'en' }))
    await page.setViewportSize({ width: 1440, height: 900 })

    await page.getByTestId('fanzine-file-input').setInputFiles(fixturePath)
    await page.assertVisible(page.getByText('Opened Printable Zine', { exact: true }))

    await page.getByRole('button', { name: 'Review', exact: true }).click()
    await page.assertVisible(
      page.getByRole('button', { name: 'Save editable .fanzine', exact: true })
    )

    const pdfPromise = page.waitForEvent('download')
    await page.getByRole('button', { name: 'Download A4 PDF', exact: true }).click()
    const pdfDownload = await pdfPromise

    assert.equal(pdfDownload.suggestedFilename(), 'fanzine-a4.pdf')
    const pdfPath = join(tempDir, 'fanzine-a4.pdf')
    await pdfDownload.saveAs(pdfPath)
    const pdf = inspectPdf(pdfPath)
    assert.equal(pdf.pageCount, 1)
    assert.equal(pdf.pages[0].orientation, 'landscape')
  })

  test('keeps the current draft when canceling overwrite confirmation for a .fanzine import', async ({
    visit,
    route,
    assert,
    cleanup,
  }) => {
    const tempDir = mkdtempSync(join(tmpdir(), 'fanzine-cancel-'))
    cleanup(() => rmSync(tempDir, { recursive: true, force: true }))

    const previewBytes = new Uint8Array(
      readFileSync(app.makePath('tests/fixtures/blue-600x300.png'))
    )
    const incomingPath = join(tempDir, 'incoming.fanzine')
    writeFileSync(
      incomingPath,
      Buffer.from(
        createMinimalFanzineArchiveBytes({
          title: 'Incoming Zine',
          coverText: 'Incoming Cover',
          previewPngBytes: previewBytes,
        })
      )
    )

    const page = await visit(route('localized.editor', { locale: 'en' }))
    await page.setViewportSize({ width: 1440, height: 900 })

    await page.getByRole('button', { name: 'Text', exact: true }).click()
    const textInput = page.getByLabel('Edit the zine text', { exact: true })
    await textInput.fill('Original Draft')
    await textInput.press('Control+Enter')
    await page.assertNotVisible(textInput)

    await page.getByTestId('fanzine-file-input').setInputFiles(incomingPath)
    const confirmDialog = page.getByRole('dialog', {
      name: 'Replace your zine with Incoming Zine?',
      exact: true,
    })
    await page.assertVisible(confirmDialog)
    await page.assertVisible(confirmDialog.getByTestId('confirm-cover-preview'))

    await confirmDialog.getByRole('button', { name: 'Keep my zine', exact: true }).click()
    await page.assertNotVisible(confirmDialog)

    await page.getByTestId('active-page').dblclick({ position: { x: 180, y: 125 } })
    const keptText = page.getByLabel('Edit the zine text', { exact: true })
    await page.assertVisible(keptText)
    assert.equal(await keptText.inputValue(), 'Original Draft')
  })

  test('replaces the active draft after confirming a .fanzine import and restores it with Undo', async ({
    visit,
    route,
    assert,
    cleanup,
  }) => {
    const tempDir = mkdtempSync(join(tmpdir(), 'fanzine-undo-'))
    cleanup(() => rmSync(tempDir, { recursive: true, force: true }))

    const incomingPath = join(tempDir, 'incoming.fanzine')
    writeFileSync(
      incomingPath,
      Buffer.from(
        createMinimalFanzineArchiveBytes({
          title: 'Temporary Zine',
          coverText: 'Temporary Cover',
        })
      )
    )

    const page = await visit(route('localized.editor', { locale: 'en' }))
    await page.setViewportSize({ width: 1440, height: 900 })

    await page.getByRole('button', { name: 'Text', exact: true }).click()
    const textInput = page.getByLabel('Edit the zine text', { exact: true })
    await textInput.fill('Undo Target Copy')
    await textInput.press('Control+Enter')
    await page.assertNotVisible(textInput)

    await page.getByTestId('fanzine-file-input').setInputFiles(incomingPath)
    const confirmDialog = page.getByRole('dialog', {
      name: 'Replace your zine with Temporary Zine?',
      exact: true,
    })
    await page.assertVisible(confirmDialog)
    await confirmDialog.getByRole('button', { name: 'Open fanzine', exact: true }).click()
    await page.assertNotVisible(confirmDialog)
    await page.assertVisible(page.getByText('Opened Temporary Zine', { exact: true }))

    await page.getByTestId('active-page').dblclick({ position: { x: 180, y: 125 } })
    const replacedText = page.getByLabel('Edit the zine text', { exact: true })
    await page.assertVisible(replacedText)
    assert.equal(await replacedText.inputValue(), 'Temporary Cover')
    await replacedText.press('Escape')
    await page.assertNotVisible(replacedText)

    await page.getByRole('status').getByRole('button', { name: 'Undo', exact: true }).click()

    await page.getByTestId('active-page').dblclick({ position: { x: 180, y: 125 } })
    const restoredText = page.getByLabel('Edit the zine text', { exact: true })
    await page.assertVisible(restoredText)
    assert.equal(await restoredText.inputValue(), 'Undo Target Copy')
  })

  test('rejects a corrupt .fanzine file without losing the active draft', async ({
    visit,
    route,
    cleanup,
  }) => {
    const tempDir = mkdtempSync(join(tmpdir(), 'fanzine-corrupt-'))
    cleanup(() => rmSync(tempDir, { recursive: true, force: true }))

    const corruptPath = join(tempDir, 'broken.fanzine')
    writeFileSync(corruptPath, 'this is definitely not a zip archive')

    const page = await visit(route('localized.editor', { locale: 'en' }))
    await page.setViewportSize({ width: 1440, height: 900 })

    await page
      .getByTestId('image-file-input')
      .setInputFiles(app.makePath('tests/fixtures/blue-600x300.png'))
    await page.assertVisible(page.getByText('1 of 8 pages', { exact: true }))

    await page.getByTestId('fanzine-file-input').setInputFiles(corruptPath)
    await page.assertVisible(page.getByText('Could not open .fanzine', { exact: true }))
    await page.assertVisible(
      page.getByText('This file is not a valid or intact .fanzine archive.', { exact: true })
    )
    await page.assertVisible(page.getByText('1 of 8 pages', { exact: true }))
  })

  test('rasterizes SVG images to PNG when exporting a .fanzine archive', async ({
    visit,
    route,
    assert,
    cleanup,
  }) => {
    const tempDir = mkdtempSync(join(tmpdir(), 'fanzine-svg-'))
    cleanup(() => rmSync(tempDir, { recursive: true, force: true }))

    const svgPath = join(tempDir, 'badge.svg')
    writeFileSync(
      svgPath,
      '<svg xmlns="http://www.w3.org/2000/svg" width="120" height="120"><rect width="120" height="120" fill="#e8612f"/></svg>'
    )

    const page = await visit(route('localized.editor', { locale: 'en' }))
    await page.setViewportSize({ width: 1440, height: 900 })

    await page.getByTestId('image-file-input').setInputFiles(svgPath)
    await page.assertVisible(page.getByText('1 of 8 pages', { exact: true }))

    await page.getByTestId('editor-file-menu').click()
    const downloadPromise = page.waitForEvent('download')
    await page.getByRole('menuitem', { name: 'Save .fanzine', exact: true }).click()
    const download = await downloadPromise
    const archivePath = join(tempDir, 'with-svg.fanzine')
    await download.saveAs(archivePath)

    const inspected = inspectFanzineArchive(archivePath)
    assert.isTrue(inspected.allCrcsValid)
    assert.isTrue(inspected.allHashesValid)
    assert.lengthOf(inspected.assetPaths, 1)
    assert.isTrue(inspected.assetPaths[0].endsWith('.png'))
  })

  test('rejects a zero-dimension SVG image with a skipped-file toast without breaking export', async ({
    visit,
    route,
    assert,
    cleanup,
  }) => {
    const tempDir = mkdtempSync(join(tmpdir(), 'fanzine-zero-svg-'))
    cleanup(() => rmSync(tempDir, { recursive: true, force: true }))

    const page = await visit(route('localized.editor', { locale: 'en' }))
    await page.setViewportSize({ width: 1440, height: 900 })

    await page.getByTestId('image-file-input').setInputFiles([
      {
        name: 'empty.svg',
        mimeType: 'image/svg+xml',
        buffer: Buffer.from(
          '<svg xmlns="http://www.w3.org/2000/svg" width="0" height="0"><circle cx="10" cy="10" r="5"/></svg>'
        ),
      },
      {
        name: 'badge.svg',
        mimeType: 'image/svg+xml',
        buffer: Buffer.from(
          '<svg xmlns="http://www.w3.org/2000/svg" width="120" height="120"><rect width="120" height="120" fill="#e8612f"/></svg>'
        ),
      },
    ])

    await page.assertVisible(page.getByText('Image not loaded', { exact: true }))
    await page.assertVisible(page.getByText('1 file was skipped: empty.svg.', { exact: true }))
    await page.assertVisible(page.getByText('1 of 8 pages', { exact: true }))

    await page.getByTestId('editor-file-menu').click()
    const downloadPromise = page.waitForEvent('download')
    await page.getByRole('menuitem', { name: 'Save .fanzine', exact: true }).click()
    const download = await downloadPromise
    const archivePath = join(tempDir, 'after-zero-svg.fanzine')
    await download.saveAs(archivePath)

    const inspected = inspectFanzineArchive(archivePath)
    assert.isTrue(inspected.allCrcsValid)
    assert.isTrue(inspected.allHashesValid)
    assert.lengthOf(inspected.assetPaths, 1)
  })

  test('rejects a zero-dimension SVG shape fill with a skipped-file toast', async ({
    visit,
    route,
  }) => {
    const page = await visit(route('localized.editor', { locale: 'en' }))
    await page.setViewportSize({ width: 1440, height: 900 })

    await page.getByRole('button', { name: 'Shape', exact: true }).click()
    await page.getByRole('menuitem', { name: 'Circle', exact: true }).click()
    const [picker] = await Promise.all([
      page.waitForEvent('filechooser'),
      page.getByRole('button', { name: 'Fill with image', exact: true }).click(),
    ])
    await picker.setFiles({
      name: 'zero-fill.svg',
      mimeType: 'image/svg+xml',
      buffer: Buffer.from(
        '<svg xmlns="http://www.w3.org/2000/svg" width="0" height="0"><circle cx="10" cy="10" r="5"/></svg>'
      ),
    })

    await page.assertVisible(page.getByText('Image not loaded', { exact: true }))
    await page.assertVisible(page.getByText('1 file was skipped: zero-fill.svg.', { exact: true }))
    await page.assertVisible(page.getByRole('button', { name: 'Fill with image', exact: true }))
  })

  test('resets the imported document title when switching to a starter template', async ({
    visit,
    route,
    assert,
    cleanup,
  }) => {
    const tempDir = mkdtempSync(join(tmpdir(), 'fanzine-reset-title-'))
    cleanup(() => rmSync(tempDir, { recursive: true, force: true }))

    const titledPath = join(tempDir, 'summer-issue.fanzine')
    writeFileSync(
      titledPath,
      Buffer.from(
        createMinimalFanzineArchiveBytes({ title: 'Summer Issue', coverText: 'Summer Issue' })
      )
    )

    const page = await visit(route('localized.editor', { locale: 'en' }))
    await page.setViewportSize({ width: 1440, height: 900 })

    await page.getByTestId('fanzine-file-input').setInputFiles(titledPath)
    await page.assertVisible(page.getByText('Opened Summer Issue', { exact: true }))

    await page.getByRole('button', { name: 'Templates', exact: true }).click()
    await page.getByRole('button', { name: 'Start with Pocket planner', exact: true }).click()
    const templateDialog = page.getByRole('dialog', {
      name: 'Replace your zine with Pocket planner?',
      exact: true,
    })
    await page.assertVisible(templateDialog)
    await templateDialog.getByRole('button', { name: 'Replace zine', exact: true }).click()
    await page.assertNotVisible(templateDialog)

    await page.getByTestId('editor-file-menu').click()
    const downloadPromise = page.waitForEvent('download')
    await page.getByRole('menuitem', { name: 'Save .fanzine', exact: true }).click()
    const download = await downloadPromise
    assert.equal(download.suggestedFilename(), 'fanzine.fanzine')
  })
})
