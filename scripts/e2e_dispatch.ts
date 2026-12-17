import { appendFileSync, readFileSync } from 'node:fs'
import { plan, previewOrigin, trustedHead } from '../tests/helpers/e2e_plan.ts'

const event = process.env.GITHUB_EVENT_NAME!
const payload = JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH!, 'utf8'))
const jobs = plan(event, payload.schedule, payload.inputs ?? {})
const output = process.env.GITHUB_OUTPUT!
if (jobs.some((job) => 'preview' in job)) {
  const number = String(payload.issue?.number ?? payload.inputs?.pr)
  const origin = previewOrigin(number)
  if (event === 'issue_comment') {
    const ready =
      'The preview deployment for **fanzines:main-x3fjwzfnu1gglkr8tie0yteb** is ready. 🟢'
    if (
      !payload.issue.pull_request ||
      payload.comment.user.id !== 226500372 ||
      payload.sender.id !== 226500372 ||
      !payload.comment.body.startsWith(ready + '\n\n[Open app](' + origin + ') |')
    )
      throw new Error('Unexpected Coolify signal')
  }
  const response = await fetch('https://api.github.com/repos/krthr/fanzines/pulls/' + number, {
    headers: { Authorization: 'Bearer ' + process.env.GH_TOKEN },
    redirect: 'error',
    signal: AbortSignal.timeout(15000),
  })
  if (!response.ok) throw new Error('GitHub PR lookup failed')
  const sha = trustedHead((await response.json()) as Parameters<typeof trustedHead>[0])
  if (process.env.FANZINES_SHA && process.env.FANZINES_SHA !== sha)
    throw new Error('PR head changed after planning')
  appendFileSync(output, `pr=${number}\nsha=${sha}\n`)
}
appendFileSync(output, 'jobs=' + JSON.stringify({ include: jobs }) + '\n')
