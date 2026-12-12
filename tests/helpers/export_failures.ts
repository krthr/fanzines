import type { TestContext } from '@japa/runner/core'
import type { Locator, Page } from 'playwright'

// Playwright's visible check also passes for controls outside a scrollport.
// flow-allow testing.md: The regression is whether an error and retry are reachable without scrolling. Check viewport intersection before any click can auto-scroll.
export function fullyInView(locator: Locator) {
  return locator.evaluate(
    (element) =>
      new Promise<boolean>((resolve) => {
        const view = element.ownerDocument.defaultView!
        const observer = new view.IntersectionObserver(
          ([entry]: { intersectionRatio: number }[]) => {
            observer.disconnect()
            resolve(entry.intersectionRatio >= 0.99)
          }
        )
        observer.observe(element)
      })
  )
}

export async function openFailedBlankDownload({ browserContext, visit, route }: TestContext) {
  await browserContext.route('**/sw.js*', (request) => request.abort())
  const page = await visit(route('localized.editor', { locale: 'en' }))
  await page.setViewportSize({ width: 1024, height: 600 })
  await page.getByRole('button', { name: 'Review', exact: true }).click()
  await page.getByRole('radio', { name: 'Digital PDF', exact: true }).check()
  await page.route('**/jspdf.js*', (request) => request.abort('connectionfailed'), { times: 1 })
  const digital = { name: 'Download digital PDF', exact: true }
  await page.getByRole('button', digital).click()
  const warning = page.getByRole('dialog', { name: 'Download a blank file?', exact: true })
  await warning.getByRole('button', digital).click()
  const alert = page.getByRole('alert')
  await page.assertVisible(alert)
  const retry = page.getByRole('button', { name: 'Retry download', exact: true })
  return { page, alert, warning, retry }
}

// Fail a single browser canvas encoding, then let the next download use the real API.
export async function failNextCanvasEncoding(page: Page) {
  await page.evaluate(`(() => {
    const canvas = HTMLCanvasElement.prototype
    const { toBlob, toDataURL } = canvas
    function restore() {
      Object.assign(canvas, { toBlob, toDataURL })
    }
    canvas.toBlob = (callback) => {
      restore()
      callback(null)
    }
    canvas.toDataURL = () => {
      restore()
      throw new DOMException('Canvas unavailable', 'InvalidStateError')
    }
  })()`)
}
