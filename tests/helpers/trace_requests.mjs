// Run in isolation so instrumenting Node HTTP cannot affect other Japa suites.
import { createRequire } from 'node:module'
import { once } from 'node:events'
import { OtelManager } from '@adonisjs/otel'
import { InMemorySpanExporter, SimpleSpanProcessor } from '@opentelemetry/sdk-trace'
import config from '#config/otel'

const exporter = new InMemorySpanExporter()
const manager = new OtelManager({
  instrumentations: config.instrumentations,
  spanProcessors: [new SimpleSpanProcessor({ exporter })],
})
manager.start()
const http = createRequire(import.meta.url)('node:http')
const server = http.createServer((request, response) => response.end(request.url))
try {
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const origin = 'http://127.0.0.1:' + server.address().port
  const path = '/oauth/google/callback?code=private-code&state=private-state&q=private-search'
  const response = await fetch(origin + path)
  if ((await response.text()) !== path) throw new Error('Callback parameters changed')
  const request = http.get(origin + '/zine-assets/private-key?X-Amz-Signature=private-signature')
  const [asset] = await once(request, 'response')
  asset.resume()
  await once(asset, 'end')
  const spans = exporter
    .getFinishedSpans()
    .map(({ name, attributes, kind }) => ({ name, attributes, kind }))
  process.stdout.write(JSON.stringify(spans))
} finally {
  server.close()
  await manager.shutdown()
}
