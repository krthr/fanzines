import type { HttpContext } from '@adonisjs/core/http'
import User from '#models/user'
import Zine from '#models/zine'
import UserTransformer from '#transformers/user_transformer'
import ZineTransformer from '#transformers/zine_transformer'
import { listAdminZinesValidator } from '#validators/admin'
import { ZinePublicationStatus } from '#values/zine_publication_status'

export default class AdminZinesController {
  async index({ inertia, request, response }: HttpContext) {
    const {
      q = '',
      status = 'all',
      userId,
      page = 1,
    } = await request.validateUsing(listAdminZinesValidator)
    response.header('X-Robots-Tag', 'noindex, nofollow')
    response.header('Cache-Control', 'private, no-store')
    inertia.encryptHistory()

    return inertia.render('admin/catalog/index', {
      filters: { q, status },
      owner: async () => {
        if (!userId) return null
        // Global lookup for the selected account, gated by admin.access.
        const user = await User.findOrFail(userId)
        return UserTransformer.transform(user).useVariant('forCatalog')
      },
      zines: async () => {
        // Global catalog for admin.access only. Leave both document blobs out of the list.
        const query = Zine.query()
          .select('id', 'userId', 'title', 'updatedAt', 'version')
          .preload('user', (user) => user.select('id', 'fullName', 'email'))
          .preload('publication', (publication) =>
            publication.select('zineId', 'status', 'publishedVersion')
          )
          .orderBy('updatedAt', 'desc')
          .orderBy('id', 'desc')

        if (userId) query.withScopes((scopes) => scopes.forUser(userId))
        if (q) {
          const pattern = `%${q.replace(/[\\%_]/g, '\\$&')}%`
          query.where((search) => {
            search
              .whereRaw("title LIKE ? ESCAPE '\\'", [pattern])
              .orWhereHas('user', (user) => user.whereRaw("email LIKE ? ESCAPE '\\'", [pattern]))
          })
        }

        if (status === 'draft') {
          query.doesntHave('publication')
        } else if (status !== 'all') {
          const statuses = {
            active: ZinePublicationStatus.ACTIVE,
            unpublished: ZinePublicationStatus.UNPUBLISHED,
            taken_down: ZinePublicationStatus.TAKEN_DOWN,
          }
          query.whereHas('publication', (publication) =>
            publication.where('status', statuses[status])
          )
        }

        const zines = await query.paginate(page, 20)
        return ZineTransformer.paginate(zines.all(), zines.getMeta()).useVariant('forAdmin')
      },
    })
  }

  async show({ inertia, params, response }: HttpContext) {
    response.header('X-Robots-Tag', 'noindex, nofollow')
    response.header('Cache-Control', 'private, no-store')
    inertia.encryptHistory()

    return inertia.render('admin/catalog/show', {
      zine: async () => {
        // Global read of the latest saved version, restricted to admin.access.
        const zine = await Zine.findOrFail(params.id)
        return ZineTransformer.transform(zine).useVariant('forAdminReader')
      },
    })
  }
}
