import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { test } from '@e2e-dev/web'
import vine from '@vinejs/vine'
import { exploreKeyboard } from '../helpers/e2e_keyboard.ts'
import { expect, isAgentError } from 'e2e'
import { editor, locale, prefix, saved } from '../helpers/e2e_locale.ts'
import { previewRoute } from '../helpers/e2e_preview.ts'
import { missions } from '../helpers/e2e_missions.ts'

const observation = vine.create({
  verdict: vine.enum(['reached', 'blocked', 'uncertain']),
  visualEvidence: vine.string().trim().minLength(1),
  findings: vine.array(
    vine.object({
      severity: vine.enum(['blocker', 'friction', 'cosmetic']),
      expected: vine.string().trim().minLength(1),
      observed: vine.string().trim().minLength(1),
    })
  ),
})

// flow-allow testing.md: e2e provides the live model and masked visual evidence outside Japa.
for (const original of missions) {
  const mission = process.env.FANZINES_LOCALE
    ? {
        ...original,
        locale,
        path:
          prefix + original.path.replace(/^\/(en|fr|pt-br)(?=\/|$)/, '').replace(/^\/$/, '') || '/',
      }
    : original
  test('Explore ' + mission.name, { timeout: 240000 }, async ({ agent, app, browser, screen }) => {
    const origin = process.env.FANZINES_URL!
    await browser.route('**/*', (route) => {
      if (process.env.FANZINES_PREVIEW) return previewRoute(route, origin, mission.path)
      return new URL(route.request.url).origin === origin ? route.continue() : route.abort()
    })
    const steps: string[] = []
    if (mission.name === 'returning') {
      await app.open(prefix + '/editor')
      await screen.getByRole('button', { name: editor.topbar.addText, exact: true }).click()
      await screen.getByLabel(editor.canvas.editText, { exact: true }).fill('Tides')
      await expect(screen.getByText(saved, { exact: true })).toBeVisible()
      steps.push('Create a cover with the text Tides and wait for local save')
    }
    await app.open(mission.path)
    steps.push('Open ' + mission.path)
    if (mission.name === 'photographer') {
      await screen.getByTestId('image-file-input').setInputFiles('tests/fixtures/blue-600x300.png')
      await expect(
        screen.getByText(process.env.FANZINES_LOCALE ? saved : 'Salvo neste navegador', {
          exact: true,
        })
      ).toBeVisible()
      steps.push('Import tests/fixtures/blue-600x300.png')
    }
    const before = await app.screenshot('start')
    const obstacles: string[] = []
    const activity = { replayed: false }
    try {
      if (mission.name === 'keyboard') {
        // Only dispatch these keys. A model instruction alone cannot prevent pointer actions.
        await exploreKeyboard(agent, browser, mission.goal, steps)
      } else {
        const result = await agent.act(
          mission.goal +
            ' Stay on this local site. Use only synthetic content. No login, checkout, external links or contact forms. Stop when done or blocked.',
          {
            timeout: 150000,
            maxModelCalls: 14,
            onBeforeAction: ({ source }) => {
              if (source === 'model') return
              activity.replayed = true
              throw new Error('Unexpected replay')
            },
            onAction: ({ summary }) => {
              steps.push(summary)
            },
          }
        )
        if (result.cache || !result.modelCalls) throw new Error('Expected live exploration')
      }
    } catch (error) {
      if (
        !isAgentError(error) ||
        ![
          'ACTION_FAILED',
          'ASSERTION_FAILED',
          'ASSERTION_INCONCLUSIVE',
          'STEP_TIMEOUT',
          'STEP_BUDGET_EXHAUSTED',
          'STEP_NO_CONCLUSION',
          'LOCATOR_NOT_FOUND',
          'LOCATOR_AMBIGUOUS',
          'AUTOMATION_UNSUPPORTED',
        ].includes(error.code)
      )
        throw error
      obstacles.push(error.explanation)
    }
    if (activity.replayed) throw new Error('Unexpected replay')
    const after = await app.screenshot('finish')
    const review = await agent.extract(
      `Goal: ${mission.goal} Steps and obstacles: ${JSON.stringify({ steps, obstacles })}. Judge only what is visible. Check layout, focus, clipping, legibility and locale (${mission.locale}). Explain visual evidence. Report concrete usability issues only, or an empty findings array. Use uncertain for unverified outcomes.`,
      { schema: observation, vision: true, timeout: 60000 }
    )
    const report = { mission, steps, before, after, obstacles, ...review }
    await writeFile(
      join(process.env.FANZINES_OUTPUT!, 'findings.json'),
      JSON.stringify(report, null, 2)
    )
    console.log(`Explore ${mission.name}: ${review.verdict}, ${review.findings.length} findings`)
  })
}
