import { FanzineFileError } from './fanzine_format.js'

type Stage =
  | 'load_exporter'
  | 'render'
  | 'image_load'
  | 'image_decode'
  | 'publication_request'
  | 'publication_response'
  | 'snapshot'
  | 'cover'
  | 'serialize'
  | 'read_asset'
  | 'rasterize'
  | 'pack'
  | 'validate_backup'
  | 'download'
  | 'upload_asset'
  | 'asset_response'
  | 'save_document'
  | 'save_response'
  | 'apply_save'
  | 'read_pending'
  | 'write_pending'
  | 'guest_revision'
  | 'sign_in'
  | 'unpack'
  | 'hydrate'
  | 'read_local'
  | 'restore_images'
  | 'restore_snapshot'
  | 'collect_images'
  | 'write_local'

const errorNames = new Set([
  'Error',
  'TypeError',
  'SyntaxError',
  'RangeError',
  'FanzineFileError',
  'CloudRequestError',
  'QuotaExceededError',
  'SecurityError',
  'NotAllowedError',
  'InvalidStateError',
  'DataCloneError',
  'AbortError',
  'TimeoutError',
  'NetworkError',
  'NotFoundError',
  'VersionError',
  'UnknownError',
  'NotReadableError',
])

// One per attempt. Never retain the exception, response body or image URL.
export class EditorOperation {
  readonly startedAt = performance.now()
  private source?: string
  private status?: number
  private requestId?: string
  signedAttempted?: boolean
  fallbackAttempted?: boolean
  cacheHit?: boolean

  constructor(
    public stage: Stage,
    src?: string
  ) {
    if (src) this.step(stage, src)
  }

  step(stage: Stage, src?: string) {
    this.stage = stage
    this.status = undefined
    this.requestId = undefined
    this.source = undefined
    this.signedAttempted = undefined
    this.fallbackAttempted = undefined
    this.cacheHit = undefined
    if (!src) return
    if (src.startsWith('blob:')) this.source = 'blob'
    else if (src.startsWith('data:')) this.source = 'data'
    else if (src.startsWith('/zines/')) this.source = 'draft'
    else if (src.startsWith('/z/')) this.source = 'reader'
    else if (src.startsWith('/images/')) this.source = 'bundled'
    else this.source = 'other'
  }

  response(response: Response) {
    this.status = response.status
    const id = response.headers.get('x-request-id')
    if (id && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(id)) this.requestId = id
  }

  failure(error: unknown) {
    const name = error instanceof Error || error instanceof DOMException ? error.name : ''
    return {
      stage: this.stage,
      asset_source: this.source,
      http_status: this.status,
      request_id: this.requestId,
      signed_attempted: this.signedAttempted,
      fallback_attempted: this.fallbackAttempted,
      cache_hit: this.cacheHit,
      error_class: errorNames.has(name) ? name : 'Unknown',
      error_code: error instanceof FanzineFileError ? error.code : undefined,
      duration_ms: Math.round(performance.now() - this.startedAt),
      online: navigator.onLine,
    }
  }
}
