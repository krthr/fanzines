import { DateTime } from 'luxon'
import type { HttpContext } from '@adonisjs/core/http'
import logger from '@adonisjs/core/services/logger'
import ZinePublication from '#models/zine_publication'
import ZinePolicy from '#policies/zine_policy'
import { moderateZineValidator } from '#validators/zine_moderation'
import { ZinePublicationStatus } from '#values/zine_publication_status'

export default class ZineModerationsController {
  async store({ auth, bouncer, i18n, params, request, response, session }: HttpContext) {
    const moderator = auth.getUserOrFail()
    // Global touch: moderator acts on a publication by id, gated by ZinePolicy.moderate.
    const publication = await ZinePublication.findOrFail(params.id)
    await bouncer.with(ZinePolicy).authorize('moderate', publication)

    const payload = await request.validateUsing(moderateZineValidator)

    if (payload.action === 'take_down') {
      publication.status = ZinePublicationStatus.TAKEN_DOWN
      publication.moderatedAt = DateTime.now()
      publication.moderatedByUserId = moderator.id
      publication.moderationReason = payload.reason ?? null
      await publication.save()
      logger.info(
        {
          moderatorId: moderator.id,
          publicationId: publication.id,
          zineId: publication.zineId,
          action: payload.action,
          hasReason: Boolean(payload.reason),
        },
        'Took down zine publication'
      )

      session.flash('success', i18n.t('admin.zines.flash.takenDown'))
      return response.redirect().back()
    }

    publication.status = ZinePublicationStatus.UNPUBLISHED
    publication.moderatedAt = null
    publication.moderatedByUserId = null
    publication.moderationReason = null
    await publication.save()
    logger.info(
      {
        moderatorId: moderator.id,
        publicationId: publication.id,
        zineId: publication.zineId,
        action: payload.action,
      },
      'Restored zine publication'
    )

    session.flash('success', i18n.t('admin.zines.flash.restored'))
    return response.redirect().back()
  }
}
