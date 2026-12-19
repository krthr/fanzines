import type { I18n } from '@adonisjs/i18n'
import type User from '#models/user'
import { DateTime } from 'luxon'
import ZineAsset from '#models/zine_asset'
import FanzineDocument from '#fanzine/fanzine_document'
import ZineImage from '#fanzine/zine_image'
import RequestLocale from '#http/request_locale'
import ZineQuotaExceededException from '#exceptions/zine_quota_exceeded_exception'
import Zine from '#models/zine'
import { MAX_TITLE_LENGTH } from '#values/zine_limits'

export default class ZineDuplicationService {
  async duplicate(user: User, source: Zine, uiI18n: I18n) {
    const [currentCount, limits] = await Promise.all([Zine.countForUser(user.id), user.limits()])
    if (currentCount >= limits.maxZines) {
      throw new ZineQuotaExceededException(
        uiI18n.t('zines.errors.maxZinesReached', { max: limits.maxZines }),
        !limits.isPro
      )
    }

    const copyI18n = RequestLocale.fromOptional(source.locale)?.i18n() ?? uiI18n
    const baseTitle = source.title.trim() || copyI18n.t('zines.untitled')
    const copyTitle = copyI18n
      .t('zines.copyTitle', { title: baseTitle })
      .trim()
      .slice(0, MAX_TITLE_LENGTH)
    const clonedDoc = FanzineDocument.parse(source.document).withTitle(copyTitle)

    const files = await ZineAsset.draftFiles(source, uiI18n.t('zines.errors.missingImage'))
    const copies: { sha256: string; image: ZineImage }[] = []
    const copiedCoverKey = source.coverKey
      ? await new ZineImage(source.coverKey).copyForCover(user.id)
      : null

    try {
      for (const file of files) {
        const image = await new ZineImage(file.storageKey).copyForFanzine(user.id)
        copies.push({ sha256: file.sha256, image })
      }
      await ZineAsset.writeTransaction(async (trx) => {
        await source.assertCurrent(trx)
        const trxLimits = await user.limits(trx)
        if ((await Zine.countForUser(user.id, trx)) >= trxLimits.maxZines) {
          throw new ZineQuotaExceededException(
            uiI18n.t('zines.errors.maxZinesReached', { max: trxLimits.maxZines }),
            !trxLimits.isPro
          )
        }

        const before = await ZineAsset.totalBytesForUser(user.id, trx)
        const copy = await Zine.create(
          {
            userId: user.id,
            ownedImagesAt: DateTime.now(),
            title: copyTitle,
            format: source.format,
            paperSize: source.paperSize,
            locale: source.locale,
            schemaVersion: source.schemaVersion,
            version: 1,
            document: clonedDoc.toValue(),
            elementCount: clonedDoc.elementCount(),
            filledPageCount: clonedDoc.filledPageCount(),
            coverKey: copiedCoverKey,
          },
          { client: trx }
        )
        await ZineAsset.attachCopies(copy, copies, trx)
        await ZineAsset.checkSpace(user, before, uiI18n.t('zines.errors.storageQuotaExceeded'), trx)
      })
    } catch (error) {
      if (copiedCoverKey)
        await new ZineImage(copiedCoverKey).deleteQuietly('failed to rollback duplicated cover')
      await Promise.all(
        copies.map(({ image }) => image.deleteQuietly('failed to rollback duplicated image'))
      )
      throw error
    }

    return copiedCoverKey
  }
}
