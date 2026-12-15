import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { test } from '@japa/runner'
import { SpanKind } from '@opentelemetry/api'

test('HTTP traces retain status and method without exposing callback or storage URLs', async ({
  assert,
}) => {
  const { stdout } = await promisify(execFile)(
    process.execPath,
    ['--import', '@poppinss/ts-exec', 'tests/helpers/trace_requests.mjs'],
    {
      env: {
        ...process.env,
        OTEL_SDK_DISABLED: 'false',
        OTEL_LOGS_EXPORTER: 'none',
        OTEL_METRICS_EXPORTER: 'none',
      },
    }
  )
  const spans: { kind: SpanKind; attributes: Record<string, unknown> }[] = JSON.parse(stdout)
  for (const kind of [SpanKind.CLIENT, SpanKind.SERVER]) {
    const requests = spans.filter(
      (span) => span.kind === kind && span.attributes['http.request.method'] === 'GET'
    )
    assert.lengthOf(requests, 2)
    for (const span of requests) assert.equal(span.attributes['http.response.status_code'], 200)
  }
  assert.notInclude(stdout, 'private-')
})
