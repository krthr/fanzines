import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import type { RunResult } from 'e2e/runner'
import { missions } from '../tests/helpers/e2e_missions.ts'
import { evidence, observation, serverLog } from '../tests/helpers/e2e_evidence.ts'

const { RUNNER_TEMP, OUTCOME, SUITE, MEDIA_RECIPIENT } = process.env
const output = join(RUNNER_TEMP!, 'evidence')
const log = join(RUNNER_TEMP!, 'journeys.log')
const events = serverLog(existsSync(log) ? readFileSync(log, 'utf8') : '')
writeFileSync(join(output, 'server.log'), events.join('\n') + '\n')
const personas: string[] = missions.map(({ name }) => name)
const ai = SUITE === 'explore' || personas.includes(SUITE!)
const suites =
  SUITE === 'explore'
    ? personas
    : SUITE === 'critical'
      ? ['editor', 'template']
      : SUITE === 'nightly'
        ? ['matrix', 'template']
        : SUITE === 'cloud'
          ? []
          : [SUITE!]
const pr = process.env.FANZINES_PREVIEW
const sha = process.env.FANZINES_SHA
const preview =
  pr && /^[1-9]\d{0,8}$/.test(pr) && sha && /^[a-f0-9]{40}$/.test(sha) ? { pr, sha } : null
const lines = [
  '## Browser journeys',
  ...(preview ? [`Preview PR #${preview.pr} at ${preview.sha}`] : []),
  '',
  'Stages run — ' +
    ([
      ...new Set(events.filter((line) => line.startsWith('Stage ')).map((stage) => stage.slice(6))),
    ].join(', ') || 'none'),
  ...['Touch', 'Rotation', 'Restored persona']
    .map((name) => {
      const count = events.filter((line) => line.startsWith(name + ' passed')).length
      return count ? '- ' + name + ' checks passed ' + count : ''
    })
    .filter(Boolean),
]
const results = []
const traces = []
let failed = OUTCOME !== 'success'
let reportFailure = false
let media = 0
for (const suite of suites) {
  if (![...personas, 'editor', 'template', 'matrix'].includes(suite))
    throw new Error('Invalid suite')
  const root = resolve('.e2e/ci', suite)
  try {
    const report: RunResult['report'] = JSON.parse(readFileSync(join(root, 'report.json'), 'utf8'))
    const { trace, ...counts } = evidence(report)
    traces.push({ suite, trace })
    const complete =
      counts.executed === (suite === 'matrix' ? 12 : 1) && counts.executed === counts.passed
    const result = { suite, ...counts, details: null as ReturnType<typeof observation> | null }
    results.push(result)
    result.details =
      ai && complete
        ? observation(JSON.parse(readFileSync(join(root, 'findings.json'), 'utf8')))
        : null
    if (!complete || (ai && !counts.calls)) failed = true
    const details = result.details
    lines.push('', `**${suite}** — ${counts.passed}/${counts.executed} passed`)
    if (ai) {
      lines.push(
        `- Calls ${counts.calls ?? 'unavailable'}, tokens ${counts.tokens ?? 'unavailable'}, estimated USD ${counts.estimatedUsd ?? 'unavailable'}`
      )
      if (details)
        lines.push(
          `- Informational verdict ${details.verdict}, ${details.obstacles} obstacles, ${details.blockers} blockers, ${details.friction} friction, ${details.cosmetic} cosmetic`
        )
    }
    if (!MEDIA_RECIPIENT || process.env.FANZINES_PREVIEW) continue
    for (const test of report.run.results) {
      for (const file of test.attempts.flatMap((attempt) => attempt.artifacts)) {
        if (!file.path) continue
        const screenshot =
          file.kind === 'screenshot' &&
          file.redaction === 'complete' &&
          file.mediaType === 'image/png' &&
          /^[\w-]+\/attempt-1\/screenshots\/[\w-]+\.png$/.test(file.path)
        // Recordings lack pixel masking. Only scripted, guest-only editor and template runs qualify.
        const video =
          !ai &&
          file.kind === 'video' &&
          file.mediaType === 'video/webm' &&
          /^[\w-]+\/attempt-1\/video\/video\.webm$/.test(file.path)
        if (!screenshot && !video) continue
        const src = join(root, 'results', file.path)
        if (realpathSync(src) !== src) throw new Error('Unexpected artifact link')
        const dest = join(output, suite + '-' + ++media + (video ? '.webm.age' : '.png.age'))
        execFileSync('age', ['-r', MEDIA_RECIPIENT, '-o', dest, src])
      }
    }
  } catch {
    reportFailure = true
    failed = true
    lines.push(`- ${suite} evidence unavailable or incomplete`)
  }
}
const last = events.findLast((event) => event.startsWith('Stage '))
const infra =
  ai ||
  (reportFailure && OUTCOME === 'success') ||
  !last ||
  ['Stage migration', 'Stage build', 'Stage server', 'Stage launch', 'Stage seed'].includes(last) ||
  events.includes('ENGINE_FAILURE')
const status = failed
  ? infra
    ? 'Infrastructure or provider failure'
    : 'Deterministic journey failed'
  : ai
    ? 'Observations collected'
    : 'Deterministic checks passed'
lines.splice(1, 0, '', status)
if (failed) lines.push('', 'Check server.log for the last stage and diagnostic codes.')
lines.push(
  '',
  `Encrypted media files ${media}. AI usage and cost ${!ai ? 'zero (deterministic)' : results.length ? 'per mission above' : 'unavailable'}.`
)
writeFileSync(join(output, 'report.json'), JSON.stringify({ status, preview, results }, null, 2))
writeFileSync(join(output, 'trace.json'), JSON.stringify(traces, null, 2))
writeFileSync(join(output, 'summary.md'), lines.join('\n') + '\n')
if (failed) process.exitCode = 1
