import { DateTime } from 'luxon'
import type { HttpContext } from '@adonisjs/core/http'
import ZinePublication from '#models/zine_publication'
import ZinePolicy from '#policies/zine_policy'
import ZinePublicationTransformer from '#transformers/zine_publication_transformer'
import { moderateZineValidator } from '#validators/zine_moderation'
import { ZinePublicationStatus } from '#values/zine_publication_status'

export default class ZineModerationsController {
  async index({ inertia, request }: HttpContext) {
    const queryText = String(request.input('q', '')).trim()
    const statusParam = request.input('status')
    const page = Math.max(1, Number(request.input('page', 1)) || 1)
    const perPage = Math.min(Math.max(1, Number(request.input('perPage', 20)) || 20), 50)

    return inertia.render('admin/zines/index', {
      publications: async () => {
        // Global touch: administrative moderation listing across all users' published zines,
        // protected at the route layer by middleware.authorize('admin.moderateZines').
        const query = ZinePublication.query()
          .preload('user')
          .if(queryText.length > 0, (builder) => {
            builder.where((sub) => {
              sub
                .where('publicId', 'like', `%${queryText}%`)
                .orWhere('title', 'like', `%${queryText}%`)
            })
          })
          .if(statusParam === 'active', (builder) => {
            builder.where('status', ZinePublicationStatus.ACTIVE)
          })
          .if(statusParam === 'taken_down', (builder) => {
            builder.where('status', ZinePublicationStatus.TAKEN_DOWN)
          })
          .orderBy('published_at', 'desc')

        const paginator = await query.paginate(page, perPage)
        return ZinePublicationTransformer.paginate(paginator.all(), paginator.getMeta()).useVariant(
          'forModeration'
        )
      },
      filters: {
        q: queryText,
        status: statusParam === 'active' || statusParam === 'taken_down' ? statusParam : 'all',
      },
    })
  }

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

      session.flash('success', i18n.t('admin.zines.flash.takenDown'))
      return response.redirect().back()
    }

    publication.status = ZinePublicationStatus.UNPUBLISHED
    publication.moderatedAt = null
    publication.moderatedByUserId = null
    publication.moderationReason = null
    await publication.save()

    session.flash('success', i18n.t('admin.zines.flash.restored'))
    return response.redirect().back()
  }
}
