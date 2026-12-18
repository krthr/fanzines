import { belongsTo, column } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import { ZinePublicationSchema } from '#database/schema'
import FanzineDocument from '#fanzine/fanzine_document'
import User from '#models/user'
import Zine from '#models/zine'
import { ZinePublicationStatus } from '#values/zine_publication_status'
import { ZineVisibility } from '#values/zine_visibility'
import type { ZineDocumentV1 } from '../../types/fanzine.js'

export default class ZinePublication extends ZinePublicationSchema {
  @column(FanzineDocument.columnCodec)
  declare document: ZineDocumentV1

  @column({
    consume: (value: unknown): boolean => Boolean(value),
  })
  declare allowDownloadFanzine: boolean

  @belongsTo(() => Zine)
  declare zine: BelongsTo<typeof Zine>

  @belongsTo(() => User)
  declare user: BelongsTo<typeof User>

  isPubliclyReadable(): boolean {
    return this.status === ZinePublicationStatus.ACTIVE
  }

  isTakenDown(): boolean {
    return this.status === ZinePublicationStatus.TAKEN_DOWN
  }

  isIndexable(): boolean {
    return this.isPubliclyReadable() && this.visibility === ZineVisibility.PUBLIC
  }

  referencesAsset(sha256: string): boolean {
    return FanzineDocument.storedAssetIds(this.document).includes(sha256)
  }
}
