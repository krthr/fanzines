import { test } from '@japa/runner'
import { spawnSync } from 'node:child_process'
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

test('CI report for {scenario}')
  .with([
    { scenario: 'guest', suite: 'editor', files: ['editor-1.png.age', 'editor-2.webm.age'] },
    { scenario: 'AI', suite: 'keyboard', files: ['keyboard-1.png.age'] },
    { scenario: 'preview', suite: 'keyboard', files: [] },
    { scenario: 'symlink', suite: 'editor', files: [] },
  ])
  .run(({ assert, cleanup }, { scenario, suite, files }) => {
    const dir = mkdtempSync(join(tmpdir(), 'journey-'))
    cleanup(() => rmSync(dir, { recursive: true, force: true }))
    const root = join(dir, '.e2e/ci', suite)
    const output = join(dir, 'evidence')
    mkdirSync(output)
    // Stand in for age. Emit only the selected source name, never the source bytes.
    writeFileSync(join(dir, 'age'), '#!/bin/sh\necho "${5##*/}" > "$4"\n', { mode: 0o700 })
    const base = 'result/attempt-1/'
    const artifacts = [
      {
        kind: 'screenshot',
        mediaType: 'image/png',
        redaction: 'complete',
        path: base + 'screenshots/frame.png',
      },
      {
        kind: 'video',
        mediaType: 'video/webm',
        redaction: 'incomplete',
        path: base + 'video/video.webm',
      },
      {
        kind: 'screenshot',
        mediaType: 'image/png',
        redaction: 'incomplete',
        path: base + 'screenshots/unsafe.png',
      },
      { kind: 'screenshot', mediaType: 'image/png', redaction: 'complete', path: '../private.png' },
      {
        kind: 'screenshot',
        mediaType: 'image/png',
        redaction: 'complete',
        path: base + 'video/video.webm',
      },
    ]
    const attempt = join(root, 'results', base)
    mkdirSync(join(attempt, 'screenshots'), { recursive: true })
    mkdirSync(join(attempt, 'video'))
    writeFileSync(join(root, 'private.png'), 'secret')
    const frame = join(attempt, 'screenshots/frame.png')
    if (scenario === 'symlink') symlinkSync(join(root, 'private.png'), frame)
    else writeFileSync(frame, 'synthetic')
    writeFileSync(join(attempt, 'video/video.webm'), 'synthetic')
    const steps = suite === 'keyboard' ? [{ kind: 'agent', model: { calls: 1 } }] : []
    const run = {
      results: [{ targetId: 'chromium-desktop', attempts: [{ steps, artifacts }] }],
      summary: { executed: 1, passed: 1 },
      usage: { modelTokens: 42 },
    }
    writeFileSync(join(root, 'report.json'), JSON.stringify({ run }))
    writeFileSync(
      join(root, 'findings.json'),
      JSON.stringify({ verdict: 'blocked', findings: [], obstacles: ['secret'] })
    )
    const result = spawnSync(process.execPath, [resolve('scripts/e2e_report.ts')], {
      cwd: dir,
      env: {
        RUNNER_TEMP: dir,
        PATH: dir,
        SUITE: suite,
        OUTCOME: 'success',
        MEDIA_RECIPIENT: 'public',
        FANZINES_PREVIEW: scenario === 'preview' ? '86' : '',
      },
    })
    assert.equal(result.status, scenario === 'symlink' ? 1 : 0)
    assert.sameMembers(readdirSync(output), [
      'report.json',
      'server.log',
      'summary.md',
      'trace.json',
      ...files,
    ])
    assert.notInclude(readFileSync(join(output, 'report.json'), 'utf8'), 'secret')
  })

test('reports {stage} failures separately')
  .with([
    { stage: 'launch', status: 'Infrastructure or provider failure' },
    { stage: 'seed', status: 'Infrastructure or provider failure' },
    { stage: 'cloud', status: 'Deterministic journey failed' },
  ])
  .run(({ assert, cleanup }, { stage, status }) => {
    const dir = mkdtempSync(join(tmpdir(), 'journey-'))
    cleanup(() => rmSync(dir, { recursive: true, force: true }))
    mkdirSync(join(dir, 'evidence'))
    writeFileSync(join(dir, 'journeys.log'), 'Stage oauth\nStage ' + stage + '\nsecret')
    const result = spawnSync(process.execPath, [resolve('scripts/e2e_report.ts')], {
      cwd: dir,
      env: { RUNNER_TEMP: dir, SUITE: 'cloud', OUTCOME: 'failure' },
    })
    assert.equal(result.status, 1)
    assert.include(readFileSync(join(dir, 'evidence/summary.md'), 'utf8'), status)
  })
