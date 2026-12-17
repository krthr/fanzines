import { test } from '@japa/runner'
import { createServer } from 'node:http'
import { once } from 'node:events'
import type { RunResult } from 'e2e/runner'
import { plan, previewOrigin, trustedHead } from '../helpers/e2e_plan.ts'
import { guestRequest, verifyPreview } from '../helpers/e2e_preview.ts'
import { evidence, observation, serverLog } from '../helpers/e2e_evidence.ts'

test('PRs select the deterministic suite only', ({ assert }) => {
  assert.deepEqual(plan('pull_request', '', {}), [{ suite: 'critical' }])
})

test('weekly exploration selects each language', ({ assert }) => {
  assert.deepEqual(
    plan('schedule', '43 4 * * 0', {}),
    ['en', 'es', 'fr', 'pt-br'].map((locale) => ({
      suite: 'explore',
      engine: 'chromium',
      locale,
      ai: true,
    }))
  )
})

test('nightly checks use the extended suite and four editor locales', ({ assert }) => {
  assert.deepEqual(plan('schedule', '17 2 * * *', {}), [
    { suite: 'nightly' },
    ...['en', 'es', 'fr', 'pt-br'].map((locale) => ({
      suite: 'editor',
      engine: 'chromium',
      locale,
    })),
  ])
})

test('manual exploration preserves the requested target', ({ assert }) => {
  assert.deepEqual(
    plan('workflow_dispatch', '', {
      scenario: 'explore',
      persona: 'teacher',
      browser: 'firefox',
      language: 'pt-br',
    }),
    [{ suite: 'teacher', engine: 'firefox', locale: 'pt-br', ai: true }]
  )
})

test('rejects invalid manual selection {$i}')
  .with([
    { browser: 'chromium; echo' },
    { scenario: 'agent' },
    { persona: 'admin' },
    { language: 'de' },
    { scenario: 'preview', persona: 'teacher' },
    { scenario: 'cloud', persona: 'free', language: 'es' },
  ])
  .run(({ assert }, override) => {
    assert.throws(() =>
      plan('workflow_dispatch', '', {
        scenario: 'editor',
        persona: 'guest',
        browser: 'chromium',
        language: 'en',
        ...override,
      })
    )
  })

test('rejects a forged preview number {$i}')
  .with(['', '01', '-1', '1.evil', '2/../', '3\n4'])
  .run(({ assert }, number) => {
    assert.throws(() => previewOrigin(number))
  })

test('rejects an untrusted PR {$i}')
  .with([
    { head: { repo: { full_name: 'krthr/fanzines' }, sha: 'bad' } },
    { state: 'closed' },
    { author_association: 'CONTRIBUTOR' },
    { base: { ref: 'feature' } },
    { head: { repo: { full_name: 'fork/fanzines' }, sha: 'a'.repeat(40) } },
  ])
  .run(({ assert }, override) => {
    assert.throws(() =>
      trustedHead({
        state: 'open',
        author_association: 'OWNER',
        base: { ref: 'main' },
        head: { repo: { full_name: 'krthr/fanzines' }, sha: 'a'.repeat(40) },
        ...override,
      })
    )
  })

test('preview rejects request {method} {path}')
  .with([
    { method: 'GET', path: '/oauth/google' },
    { method: 'GET', path: '/en/editor?token=x' },
    { method: 'POST', path: '/en/editor' },
    { method: 'GET', path: '.evil/en/editor' },
    { method: 'GET', path: '/assets/../login' },
  ])
  .run(({ assert }, { method, path }) => {
    const origin = previewOrigin('86')
    assert.isFalse(guestRequest(origin, '/en/editor', { url: origin + path, method, headers: {} }))
  })

test('preview requires a healthy matching revision without redirects ({state})')
  .with(['ready', 'old', 'redirect', 'down'])
  .run(async ({ assert }, state) => {
    // Outside service: Coolify preview HTTP responses.
    const sha = 'a'.repeat(40)
    await using server = createServer((request, response) => {
      if (request.url === '/health') {
        response.writeHead(state === 'down' ? 503 : 200).end()
        return
      }
      if (state === 'redirect' && request.url !== '/current') {
        response.writeHead(302, { Location: '/current' }).end()
        return
      }
      response.end(state === 'old' ? 'b'.repeat(40) : sha)
    }).listen(0, '127.0.0.1')
    await once(server, 'listening')
    const address = server.address()
    if (!address || typeof address === 'string') throw new Error('Missing port')
    const verify = () => verifyPreview('http://127.0.0.1:' + address.port, sha)
    if (state === 'ready') return await assert.doesNotReject(verify)
    await assert.rejects(verify)
  })

test('server diagnostics exclude secrets even on startup failure', ({ assert }) => {
  assert.deepEqual(
    serverLog(
      'Stage server\n[12:00:00.001] ERROR (fanzines): token=secret\nSet-Cookie: abc\nEADDRINUSE /private'
    ),
    ['Stage server', 'ERROR', 'EADDRINUSE']
  )
})

test('a blocked observation keeps only counts and verdict', ({ assert }) => {
  const result = observation({
    verdict: 'blocked',
    obstacles: ['secret'],
    findings: [{ severity: 'friction' }],
  })
  assert.deepEqual(result, {
    verdict: 'blocked',
    obstacles: 1,
    findings: 1,
    blockers: 0,
    friction: 1,
    cosmetic: 0,
  })
})

test('estimates distinguish unavailable from zero ({expected})')
  .with([
    { costs: [0, 0], expected: 0 },
    { costs: [0.02, 0.02], expected: 0.04 },
    { costs: [0.02, undefined], expected: null },
  ])
  .run(({ assert }, { costs, expected }) => {
    const steps = costs.map((estimatedCostUsd) => ({
      kind: 'agent',
      status: 'passed',
      label: 'secret',
      model: { calls: 1, estimatedCostUsd },
    }))
    const report = {
      run: {
        summary: { passed: 1, executed: 1 },
        usage: { modelTokens: 42 },
        results: [{ targetId: 'secret', attempts: [{ steps }] }],
      },
    } as unknown as RunResult['report']
    const result = evidence(report)
    assert.equal(result.estimatedUsd, expected)
    assert.notInclude(JSON.stringify(result), 'secret')
  })

test('accepts a trusted same-repository head', ({ assert }) => {
  const sha = 'a'.repeat(40)
  assert.equal(
    trustedHead({
      state: 'open',
      author_association: 'OWNER',
      base: { ref: 'main' },
      head: { repo: { full_name: 'krthr/fanzines' }, sha },
    }),
    sha
  )
})

test('starts a guest keyboard mission for a ready signal', ({ assert }) => {
  assert.deepEqual(plan('issue_comment', '', {}), [
    { suite: 'keyboard', engine: 'chromium', locale: 'en', ai: true, preview: true },
  ])
})

test('dispatches {scenario} for {persona}')
  .with([
    { scenario: 'editor', persona: 'guest', expected: { suite: 'editor' } },
    { scenario: 'cloud', persona: 'free', expected: { suite: 'cloud' } },
    {
      scenario: 'preview',
      persona: 'keyboard',
      expected: { suite: 'keyboard', ai: true, preview: true },
    },
  ])
  .run(({ assert }, { scenario, persona, expected }) => {
    assert.deepEqual(
      plan('workflow_dispatch', '', { scenario, persona, browser: 'chromium', language: 'en' }),
      [{ ...expected, engine: 'chromium', locale: 'en' }]
    )
  })
