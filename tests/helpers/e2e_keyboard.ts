import type { Browser } from '@e2e-dev/web'
import type { Agent } from 'e2e'
import vine from '@vinejs/vine'

export async function exploreKeyboard(
  agent: Agent,
  browser: Browser,
  goal: string,
  steps: string[]
) {
  const schema = vine.create({
    keys: vine
      .array(vine.enum(['Tab', 'Shift+Tab', 'Enter', 'Escape', 'Space', 'ArrowDown', 'ArrowRight']))
      .maxLength(5),
  })
  for (const turn of Array.from({ length: 8 }, (_, index) => index + 1)) {
    const { keys } = await agent.extract(
      goal +
        ` Turn ${turn} of 8. Choose the next 1–5 keys based on focus. Return an empty array once done or stuck. History: ` +
        steps.join(', '),
      { schema, vision: true }
    )
    if (!keys.length) break
    for (const key of keys) {
      await browser.keyboard.press(key)
      steps.push(key)
    }
  }
}
