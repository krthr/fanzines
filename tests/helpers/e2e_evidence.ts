import type { RunResult } from 'e2e/runner'
import { missions } from './e2e_missions.ts'

const stages = [
  'launch',
  'seed',
  'restore',
  'migration',
  'build',
  'server',
  'oauth',
  'cloud',
  'publish',
  'limits',
  'dashboard',
  'touch',
  'exports',
  'backup',
  'rotation',
  'editor',
  'matrix',
  'template',
  ...missions.map(({ name }) => name),
]

export function serverLog(raw: string) {
  const events: string[] = []
  for (const line of raw.split('\n')) {
    if (line.startsWith('Stage ') && stages.includes(line.slice(6))) events.push(line)
    if (/^App http:\/\/127\.0\.0\.1:\d+$/.test(line)) events.push('Server ready')
    const level = line.match(/^\[[\d:.]+\] (WARN|ERROR|FATAL) \(fanzines\):/)?.[1]
    if (level) events.push(level)
    if (
      /^(Rotation passed (chromium|firefox|webkit)|Touch passed (chromium|firefox|webkit) (phone|landscape|tablet)|Restored persona passed (free|pro|admin|quota))$/.test(
        line
      )
    )
      events.push(line)
  }
  for (const marker of [
    'Missing E2E_OPENAI_API_KEY',
    'Preview revision mismatch',
    'Preview unhealthy',
    'ECONNREFUSED',
    'EADDRINUSE',
    'SQLITE_ERROR',
    'MODULE_NOT_FOUND',
    'TimeoutError',
    'AssertionError',
    'MODEL_UNAVAILABLE',
    'MODEL_PROVIDER_FAILED',
    'MODEL_OUTPUT_INVALID',
    'ENGINE_FAILURE',
  ]) {
    if (raw.includes(marker)) events.push(marker)
  }
  return events
}

export function observation(value: {
  verdict: string
  findings: { severity: string }[]
  obstacles: string[]
}) {
  if (
    !['reached', 'blocked', 'uncertain'].includes(value.verdict) ||
    !Array.isArray(value.findings) ||
    !Array.isArray(value.obstacles)
  )
    throw new Error('Invalid observation')
  return {
    verdict: value.verdict,
    obstacles: value.obstacles.length,
    findings: value.findings.length,
    blockers: value.findings.filter((item) => item.severity === 'blocker').length,
    friction: value.findings.filter((item) => item.severity === 'friction').length,
    cosmetic: value.findings.filter((item) => item.severity === 'cosmetic').length,
  }
}

export function evidence({ run }: RunResult['report']) {
  const steps = run.results.flatMap((result) => result.attempts.flatMap((attempt) => attempt.steps))
  const models = steps.flatMap((step) => step.model ?? [])
  const cost = models.map((model) => model.estimatedCostUsd)
  const trace = run.results
    .filter((result) => result.attempts.length)
    .map((result) => ({
      target: /^(chromium|firefox|webkit)-(desktop|phone|landscape|tablet)$/.test(result.targetId)
        ? result.targetId
        : 'unknown',
      steps: result.attempts.flatMap((attempt) =>
        attempt.steps.map(({ kind, status, durationMs }) => ({
          kind: ['agent', 'locator', 'assertion', 'app', 'resource', 'screen'].includes(kind)
            ? kind
            : 'other',
          status: ['passed', 'failed', 'blocked', 'timed-out', 'cancelled'].includes(status)
            ? status
            : 'unknown',
          durationMs: Number.isFinite(durationMs) ? durationMs : null,
        }))
      ),
    }))
  return {
    trace,
    passed: Number(run.summary.passed),
    executed: Number(run.summary.executed),
    calls: models.length ? models.reduce((sum, model) => sum + Number(model.calls), 0) : null,
    tokens: models.length ? Number(run.usage.modelTokens) : null,
    estimatedUsd:
      cost.length && cost.every((n) => typeof n === 'number' && Number.isFinite(n) && n >= 0)
        ? cost.reduce((sum, n) => sum! + n!, 0)
        : null,
  }
}
