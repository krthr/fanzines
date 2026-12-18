import { getActiveTest } from '@japa/runner'
import type { TestContext } from '@japa/runner/core'
import type { Page } from 'playwright'

export async function waitForAppServiceWorker(page: Page) {
  const activeTest = getActiveTest()
  if (!activeTest) {
    throw new Error('waitForAppServiceWorker must be called inside a test')
  }

  activeTest.cleanup(async () => {
    if (page.isClosed()) {
      await page.context().setOffline(false)
      return
    }

    try {
      await page.evaluate(async () => {
        const sw = (
          globalThis.navigator as unknown as {
            serviceWorker?: {
              getRegistrations: () => Promise<Array<{ unregister: () => Promise<boolean> }>>
            }
          }
        ).serviceWorker
        const cacheStorage = (
          globalThis as unknown as {
            caches?: {
              keys: () => Promise<string[]>
              delete: (key: string) => Promise<boolean>
            }
          }
        ).caches

        if (sw) {
          const registrations = await sw.getRegistrations()
          await Promise.all(registrations.map((reg) => reg.unregister()))
        }

        if (cacheStorage) {
          const keys = await cacheStorage.keys()
          await Promise.all(keys.map((key) => cacheStorage.delete(key)))
        }
      })
    } catch {
      // Ignore teardown evaluation errors if the page already navigated away.
    }

    await page.context().setOffline(false)
  })

  await page.evaluate(async () => {
    const sw = (
      globalThis.navigator as unknown as {
        serviceWorker: {
          ready: Promise<unknown>
          controller: unknown
          addEventListener: (
            event: string,
            listener: () => void,
            options: { once: boolean }
          ) => void
        }
      }
    ).serviceWorker

    await sw.ready
    if (sw.controller) {
      return
    }

    await new Promise<void>((resolve) => {
      sw.addEventListener('controllerchange', () => resolve(), { once: true })
    })
  })
}

export async function prepareEnglishEditor({ visit, route }: TestContext) {
  const page = await visit(route('localized.editor', { locale: 'en' }))
  await waitForAppServiceWorker(page)
  await page.getByTestId('editor-file-menu').click()
  await page.assertVisible(page.getByText('Ready for offline editing', { exact: true }))
  await page.keyboard.press('Escape')
  return page
}
