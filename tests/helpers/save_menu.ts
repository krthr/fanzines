import type { Page } from 'playwright'

export async function saveToCloud(page: Page) {
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await page.getByRole('menuitem', { name: /^(Sign in to save|Save) to cloud$/ }).click()
}

export async function downloadByShortcut(page: Page) {
  await page.keyboard.press('Control+s')
  await page.getByRole('menuitem', { name: 'Download .fanzine', exact: true }).click()
}
