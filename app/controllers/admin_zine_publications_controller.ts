import type { HttpContext } from '@adonisjs/core/http'
import ZinePublication from '#models/zine_publication'
import ZinePublicationTransformer from '#transformers/zine_publication_transformer'
import { listModerationPublicationsValidator } from '#validators/zine_moderation'
import { ZinePublicationStatus } from '#values/zine_publication_status'

export default class AdminZinePublicationsController {
  async index({ inertia, request, response }: HttpContext) {
    const filters = await request.validateUsing(listModerationPublicationsValidator)
    const queryText = filters.q ?? ''
    const statusParam = filters.status ?? 'all'
    const page = filters.page ?? 1
    const perPage = filters.perPage ?? 20
    const escapedPrefix = queryText.replace(/[\\%_]/g, '\\$&')

    response.header('X-Robots-Tag', 'noindex, nofollow')
    inertia.encryptHistory()

    return inertia.render('admin/zines/index', {
      publications: async () => {
        // Global touch: administrative moderation listing across all users' published zines,
        // protected at the route layer by middleware.authorize('admin.moderateZines').
        const query = ZinePublication.query()
          .preload('user')
          .if(queryText.length > 0, (builder) => {
            builder.where((sub) => {
              sub
                .where('publicId', queryText)
                .orWhereRaw("title LIKE ? ESCAPE '\\'", [`${escapedPrefix}%`])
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
        status: statusParam,
      },
    })
  }
}
