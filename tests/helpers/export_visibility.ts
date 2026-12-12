import type { Locator } from 'playwright'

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
