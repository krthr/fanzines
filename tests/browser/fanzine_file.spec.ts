import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from '@japa/runner'
import app from '@adonisjs/core/services/app'
import {
  createMinimalFanzineArchiveBytes,
  inspectFanzineArchive,
} from '#tests/helpers/fanzine_inspect'

test.group('Fanzines .fanzine export and import', () => {
  test('exports a self-contained .fanzine archive, resets, and re-imports with full fidelity', async ({
    visit,
    route,
    assert,
    cleanup,
  }) => {
    const tempDir = mkdtempSync(join(tmpdir(), 'fanzine-e2e-'))
    cleanup(() => rmSync(tempDir, { recursive: true, force: true }))

    const page = await visit(route('localized.editor', { locale: 'en' }))
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.assertVisible(page.getByRole('heading', { name: 'Zine editor', exact: true }))

    // Start from the Photo zine starter (bundled template images, risograph filter, custom back cover).
    await page.getByRole('button', { name: 'Templates', exact: true }).click()
    await page.getByRole('button', { name: 'Start with Photo zine', exact: true }).click()
    await page.assertVisible(page.getByText('8 of 8 pages', { exact: true }))

    // Add a user-uploaded photo onto the front cover as well.
    await page
      .locator('input[type="file"][accept="image/*"]')
      .setInputFiles(app.makePath('tests/fixtures/blue-600x300.png'))

    // Save .fanzine from the File menu and verify the downloaded archive on disk.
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
    // Bundled starter template images + user uploaded PNG are self-contained inside assets/.
    assert.isAtLeast(inspected.assetPaths.length, 2)
    assert.isNotNull(inspected.previewPath)

    // Reset the editor back to an empty zine.
    page.once('dialog', (dialog) => dialog.accept())
    await page.getByRole('button', { name: 'Reset zine', exact: true }).click()
    await page.assertVisible(page.getByText('0 of 8 pages', { exact: true }))
    await page.assertVisible(page.getByRole('button', { name: 'Open .fanzine', exact: true }))

    // Re-import the saved .fanzine file into the empty editor (no overwrite confirmation needed).
    await page.getByTestId('fanzine-file-input').setInputFiles(savedPath)
    await page.assertVisible(page.getByText('Opened fanzine.fanzine', { exact: true }))
    await page.assertVisible(page.getByText('8 of 8 pages', { exact: true }))

    // Verify Review & PDF export still succeed cleanly on the re-imported zine.
    await page.getByRole('button', { name: 'Review', exact: true }).click()
    await page.assertVisible(
      page.getByRole('button', { name: 'Save editable .fanzine', exact: true })
    )
    const pdfPromise = page.waitForEvent('download')
    await page.getByRole('button', { name: 'Download PDF', exact: true }).click()
    const pdfDownload = await pdfPromise
    assert.equal(pdfDownload.suggestedFilename(), 'fanzine-a4.pdf')
  })

  test('prompts for confirmation before overwriting an existing draft and supports Cancel and Undo', async ({
    visit,
    route,
    cleanup,
  }) => {
    const tempDir = mkdtempSync(join(tmpdir(), 'fanzine-confirm-'))
    cleanup(() => rmSync(tempDir, { recursive: true, force: true }))

    const page = await visit(route('localized.editor', { locale: 'en' }))
    await page.setViewportSize({ width: 1440, height: 900 })

    // Export an 8-page starter to disk first.
    await page.getByRole('button', { name: 'Templates', exact: true }).click()
    await page.getByRole('button', { name: 'Start with Pocket planner', exact: true }).click()
    await page.assertVisible(page.getByText('8 of 8 pages', { exact: true }))

    await page.getByTestId('editor-file-menu').click()
    const downloadPromise = page.waitForEvent('download')
    await page.getByRole('menuitem', { name: 'Save .fanzine', exact: true }).click()
    const download = await downloadPromise
    const savedPath = join(tempDir, 'planner.fanzine')
    await download.saveAs(savedPath)

    // Reset and create a 1-page draft with custom content.
    page.once('dialog', (dialog) => dialog.accept())
    await page.getByRole('button', { name: 'Reset zine', exact: true }).click()
    await page.assertVisible(page.getByText('0 of 8 pages', { exact: true }))

    await page
      .locator('input[type="file"][accept="image/*"]')
      .setInputFiles(app.makePath('tests/fixtures/blue-600x300.png'))
    await page.assertVisible(page.getByText('1 of 8 pages', { exact: true }))

    // Attempt import: confirmation modal must appear with cover thumbnail; cancelling keeps the 1-page draft.
    await page.getByTestId('fanzine-file-input').setInputFiles(savedPath)
    const confirmDialog = page.getByRole('dialog', {
      name: 'Replace your zine with planner.fanzine?',
      exact: true,
    })
    await page.assertVisible(confirmDialog)
    await page.assertVisible(confirmDialog.getByTestId('confirm-cover-preview'))
    await confirmDialog.getByRole('button', { name: 'Keep my zine', exact: true }).click()
    await page.assertNotVisible(confirmDialog)
    await page.assertVisible(page.getByText('1 of 8 pages', { exact: true }))

    // Import again and confirm: loads all 8 pages and offers Undo.
    await page.getByTestId('fanzine-file-input').setInputFiles(savedPath)
    await page.assertVisible(confirmDialog)
    await confirmDialog.getByRole('button', { name: 'Open fanzine', exact: true }).click()
    await page.assertNotVisible(confirmDialog)
    await page.assertVisible(page.getByText('8 of 8 pages', { exact: true }))

    // Undo restores the previous 1-page draft.
    await page.getByRole('button', { name: 'Undo', exact: true }).click()
    await page.assertVisible(page.getByText('1 of 8 pages', { exact: true }))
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
      .locator('input[type="file"][accept="image/*"]')
      .setInputFiles(app.makePath('tests/fixtures/blue-600x300.png'))
    await page.assertVisible(page.getByText('1 of 8 pages', { exact: true }))

    await page.getByTestId('fanzine-file-input').setInputFiles(corruptPath)
    await page.assertVisible(page.getByText('Could not open .fanzine', { exact: true }))
    await page.assertVisible(
      page.getByText('This file is not a valid or intact .fanzine archive.', { exact: true })
    )
    await page.assertVisible(page.getByText('1 of 8 pages', { exact: true }))
  })

  test('rasterizes SVG images to PNG on export and resets document title when switching to a starter', async ({
    visit,
    route,
    assert,
    cleanup,
  }) => {
    const tempDir = mkdtempSync(join(tmpdir(), 'fanzine-svg-meta-'))
    cleanup(() => rmSync(tempDir, { recursive: true, force: true }))

    const svgPath = join(tempDir, 'badge.svg')
    writeFileSync(
      svgPath,
      '<svg xmlns="http://www.w3.org/2000/svg" width="120" height="120"><rect width="120" height="120" fill="#e8612f"/></svg>'
    )

    const titledPath = join(tempDir, 'summer-issue.fanzine')
    writeFileSync(
      titledPath,
      Buffer.from(
        createMinimalFanzineArchiveBytes({ title: 'Summer Issue', coverText: 'Summer Issue' })
      )
    )

    const page = await visit(route('localized.editor', { locale: 'en' }))
    await page.setViewportSize({ width: 1440, height: 900 })

    // 1. Upload an SVG image and verify .fanzine export rasterizes it cleanly into a valid PNG asset.
    await page.locator('input[type="file"][accept="image/*"]').setInputFiles(svgPath)
    await page.assertVisible(page.getByText('1 of 8 pages', { exact: true }))

    await page.getByTestId('editor-file-menu').click()
    const svgExportPromise = page.waitForEvent('download')
    await page.getByRole('menuitem', { name: 'Save .fanzine', exact: true }).click()
    const svgDownload = await svgExportPromise
    const svgArchivePath = join(tempDir, 'with-svg.fanzine')
    await svgDownload.saveAs(svgArchivePath)

    const svgInspected = inspectFanzineArchive(svgArchivePath)
    assert.isTrue(svgInspected.allCrcsValid)
    assert.isTrue(svgInspected.allHashesValid)
    assert.lengthOf(svgInspected.assetPaths, 1)
    assert.isTrue(svgInspected.assetPaths[0].endsWith('.png'))

    // 2. Import a titled .fanzine, then switch to a starter template and verify title resets on save.
    await page.getByTestId('fanzine-file-input').setInputFiles(titledPath)
    const importDialog = page.getByRole('dialog', {
      name: 'Replace your zine with Summer Issue?',
      exact: true,
    })
    await page.assertVisible(importDialog)
    await importDialog.getByRole('button', { name: 'Open fanzine', exact: true }).click()
    await page.assertNotVisible(importDialog)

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
    const resetMetaDownloadPromise = page.waitForEvent('download')
    await page.getByRole('menuitem', { name: 'Save .fanzine', exact: true }).click()
    const resetMetaDownload = await resetMetaDownloadPromise
    assert.equal(resetMetaDownload.suggestedFilename(), 'fanzine.fanzine')
  })
})
