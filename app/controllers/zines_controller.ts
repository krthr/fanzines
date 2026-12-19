import { DateTime } from 'luxon'
import type { HttpContext } from '@adonisjs/core/http'
import app from '@adonisjs/core/services/app'
import FanzineDocument from '#fanzine/fanzine_document'
import ImagePayload from '#fanzine/image_payload'
import ZineImage from '#fanzine/zine_image'
import ClientConnection from '#http/client_connection'
import RequestLocale from '#http/request_locale'
import ZineConflictException from '#exceptions/zine_conflict_exception'
import ZineQuotaExceededException from '#exceptions/zine_quota_exceeded_exception'
import UserEntitlement from '#models/user_entitlement'
import Zine from '#models/zine'
import ZineAsset from '#models/zine_asset'
import ZinePolicy from '#policies/zine_policy'
import LibraryQuotaTransformer from '#transformers/library_quota_transformer'
import UserPlanTransformer from '#transformers/user_plan_transformer'
import ZineTransformer from '#transformers/zine_transformer'
import { editorReturnValidator } from '#validators/social_auth'
import type { EditorReturn } from '../../types/editor_sign_in.js'
import {
  createZineValidator,
  listZinesValidator,
  updateZineValidator,
  zineLocaleValidator,
} from '#validators/zine'

export default class ZinesController {
  async index({ auth, inertia, request, response, session }: HttpContext) {
    const user = auth.getUserOrFail()
    const filters = await request.validateUsing(listZinesValidator)

    response.header('X-Robots-Tag', 'noindex, nofollow')
    response.header('Cache-Control', 'private, no-store')
    inertia.encryptHistory()

    return inertia.render('zines/index', {
      lifetimeUpgrade: (): { notice: string | null; price: string } | null => {
        if (!filters.upgradeId) return null
        const upgrade = session.get('lifetimeUpgrade')
        if (upgrade?.userId !== user.id || upgrade.upgradeId !== filters.upgradeId) return null
        session.forget('lifetimeUpgrade')
        return { notice: upgrade.notice, price: upgrade.price }
      },
      zines: async () => {
        const paginator = await user
          .related('zines')
          .query()
          .preload('publication')
          .orderBy('updated_at', 'desc')
          .orderBy('id', 'desc')
          .paginate(filters.page ?? 1, filters.perPage ?? 18)

        return ZineTransformer.paginate(paginator.all(), paginator.getMeta()).useVariant(
          'forLibrary'
        )
      },
      plan: async () => {
        const entitlement = await UserEntitlement.forUserOrDefault(user.id)
        return UserPlanTransformer.transform(entitlement)
      },
      quota: async () => {
        const [usedZines, storage] = await Promise.all([
          Zine.countForUser(user.id),
          ZineAsset.storageForUser(user.id),
        ])
        return LibraryQuotaTransformer.transform({
          usedZines,
          usedBytes: storage.reduce((sum, row) => sum + row.charged, 0),
          storage,
        })
      },
    })
  }

  async create({ auth, inertia, request, response, session }: HttpContext) {
    const { signIn } = await request.validateUsing(editorReturnValidator)
    const result: EditorReturn | undefined = session.get('auth_editor_return')
    if (signIn && result?.token === signIn) {
      session.forget('auth_editor_return')
      response.header('Cache-Control', 'private, no-store')
      if ((auth.user?.id ?? null) === result.signIn.userId) {
        session.flashMessages.set('editorSignIn', result.signIn)
        if (result.error) session.flashMessages.set('error', result.error)
      }
    }

    // Logout clears the history key. Back must not restore a signed-in local draft.
    if (auth.user) inertia.encryptHistory()
    return inertia.render('editor', {})
  }

  async show({ auth, bouncer, params, response, serialize }: HttpContext) {
    response.header('Cache-Control', 'private, no-store')
    const zine = await auth
      .getUserOrFail()
      .related('zines')
      .query()
      .where('id', params.id)
      .firstOrFail()
    await bouncer.with(ZinePolicy).authorize('view', zine)
    return serialize(ZineTransformer.transform(zine).useVariant('forRecovery'))
  }

  async edit({ auth, bouncer, inertia, params, response }: HttpContext) {
    const user = auth.getUserOrFail()
    const zine = await user
      .related('zines')
      .query()
      .where('id', params.id)
      .preload('publication')
      .firstOrFail()

    await bouncer.with(ZinePolicy).authorize('view', zine)

    response.header('X-Robots-Tag', 'noindex, nofollow')
    response.header('Cache-Control', 'private, no-store')
    inertia.encryptHistory()

    return inertia.render('editor', {
      zine: async () => {
        const urls = await ZineAsset.signedUrlsFor(zine)
        return ZineTransformer.transform(zine, urls).useVariant('forEditor')
      },
    })
  }

  async store(ctx: HttpContext) {
    const { auth, bouncer, i18n, request, response, serialize, session } = ctx
    const user = auth.getUserOrFail()
    // flow-allow authorization.md: the create policy needs the validated account ID to reject a switched session.
    const payload = await request.validateUsing(createZineValidator)
    await bouncer.with(ZinePolicy).authorize('create', payload.expectedUserId)

    const creationKey = payload.handoffKey ?? payload.uploadSession
    let result: { zine: Zine; created: boolean } | null = null
    if (creationKey) {
      const existing = await user.related('zines').query().where('handoffKey', creationKey).first()
      if (existing) {
        result = { zine: existing, created: false }
      }
    }

    if (!result) {
      const [currentCount, limits] = await Promise.all([Zine.countForUser(user.id), user.limits()])
      if (currentCount >= limits.maxZines) {
        throw new ZineQuotaExceededException(
          i18n.t('zines.errors.maxZinesReached', { max: limits.maxZines }),
          !limits.isPro
        )
      }

      const parsed =
        payload.title !== undefined
          ? payload.document.withTitle(payload.title ?? '')
          : payload.document

      await ZineAsset.checkUploads(
        user.id,
        parsed,
        i18n.t('zines.errors.missingImage'),
        creationKey
      )
      let uploadedCover: ZineImage | null = null
      if (payload.cover?.tmpPath) {
        const cover = await ImagePayload.fromCoverFile(payload.cover.tmpPath)
        uploadedCover = await ZineImage.forCover(user.id, cover).store(cover)
      }

      try {
        result = await ZineAsset.writeTransaction(async (trx) => {
          if (uploadedCover) {
            const coverToClean = uploadedCover
            trx.after('rollback', () =>
              coverToClean.deleteQuietly('failed to rollback zine cover upload')
            )
          }

          if (creationKey) {
            const existing = await Zine.query({ client: trx })
              .where('userId', user.id)
              .where('handoffKey', creationKey)
              .first()
            if (existing) {
              if (uploadedCover) {
                const coverToClean = uploadedCover
                trx.after('commit', () =>
                  coverToClean.deleteQuietly('failed to clean duplicate handoff zine cover')
                )
              }
              return { zine: existing, created: false }
            }
          }

          const trxLimits = await user.limits(trx)
          if ((await Zine.countForUser(user.id, trx)) >= trxLimits.maxZines) {
            throw new ZineQuotaExceededException(
              i18n.t('zines.errors.maxZinesReached', { max: trxLimits.maxZines }),
              !trxLimits.isPro
            )
          }

          const before = await ZineAsset.totalBytesForUser(user.id, trx)
          const docValue = parsed.toValue()
          const record = await Zine.create(
            {
              userId: user.id,
              handoffKey: creationKey ?? null,
              ownedImagesAt: DateTime.now(),
              title: parsed.title(),
              format: docValue.format,
              paperSize: docValue.paperSize,
              locale: payload.locale ?? parsed.locale(),
              schemaVersion: docValue.schemaVersion,
              version: 1,
              document: docValue,
              elementCount: parsed.elementCount(),
              filledPageCount: parsed.filledPageCount(),
              coverKey: uploadedCover?.key ?? null,
            },
            { client: trx }
          )
          const verified = await ZineAsset.verifyDocument(
            record,
            parsed,
            trx,
            i18n.t('zines.errors.missingImage'),
            creationKey
          )
          record.document = verified.toValue()
          await record.save()
          await ZineAsset.checkSpace(user, before, i18n.t('zines.errors.storageQuotaExceeded'), trx)
          return { zine: record, created: true }
        })
      } catch (error) {
        if (!creationKey) throw error
        const existing = await user
          .related('zines')
          .query()
          .where('handoffKey', creationKey)
          .first()
        if (!existing) throw error
        result = { zine: existing, created: false }
      }
    }

    const { zine, created } = result
    if (!created) {
      await bouncer.with(ZinePolicy).authorize('view', zine)
      await zine.load('publication')
    }

    if (created) {
      const posthog = await app.container.make('posthog')
      posthog?.capture({
        distinctId: String(user.id),
        event: 'zine_cloud_created',
        properties: {
          app: 'fanzines',
          surface: 'server',
          format: zine.format,
          paper_size: zine.paperSize,
          locale: zine.locale,
          element_count: zine.elementCount,
          filled_page_count: zine.filledPageCount,
          has_cover: Boolean(zine.coverKey),
        },
      })
    }

    if (new ClientConnection(ctx).expectsJson()) {
      return serialize(ZineTransformer.transform(zine, {}, created).useVariant('forSaveResult'))
    }

    session.flash('success', i18n.t('zines.flash.created'))
    const locale = RequestLocale.fromContext(ctx)
    return locale.isDefault()
      ? response.redirect().toRoute('zines.edit', { id: zine.id })
      : response.redirect().toRoute('localized.zines.edit', { locale: locale.code, id: zine.id })
  }

  async update(ctx: HttpContext) {
    const { auth, bouncer, i18n, params, request, response, serialize, session } = ctx
    const user = auth.getUserOrFail()
    const zine = await user
      .related('zines')
      .query()
      .where('id', params.id)
      .preload('publication')
      .firstOrFail()

    await bouncer.with(ZinePolicy).authorize('update', zine)

    const payload = await request.validateUsing(updateZineValidator)
    const activeI18n = payload.uiLocale ? new RequestLocale(payload.uiLocale).i18n() : i18n

    if (payload.expectedVersion !== undefined && payload.expectedVersion !== zine.version) {
      throw new ZineConflictException(zine.version, zine.updatedAt.toISO()!)
    }

    let parsed = payload.document ?? FanzineDocument.parse(zine.document)
    if (payload.title !== undefined) parsed = parsed.withTitle(payload.title ?? '')

    await ZineAsset.checkUploads(
      user.id,
      parsed,
      activeI18n.t('zines.errors.missingImage'),
      payload.uploadSession,
      zine
    )
    const previousCoverKey = zine.coverKey
    let uploadedCover: ZineImage | null = null
    if (payload.cover?.tmpPath) {
      const cover = await ImagePayload.fromCoverFile(payload.cover.tmpPath)
      uploadedCover = await ZineImage.forCover(user.id, cover).store(cover)
    }

    const nextCoverKey = uploadedCover?.key ?? previousCoverKey
    const expectedVersion = payload.expectedVersion ?? zine.version
    const nextVersion = expectedVersion + 1
    const now = DateTime.now()

    await ZineAsset.writeTransaction(async (trx) => {
      if (uploadedCover) {
        const coverToClean = uploadedCover
        trx.after('rollback', () =>
          coverToClean.deleteQuietly('failed to rollback zine cover update')
        )
      }

      await zine.assertCurrent(trx)
      const before = await ZineAsset.totalBytesForUser(user.id, trx)
      parsed = await ZineAsset.verifyDocument(
        zine,
        parsed,
        trx,
        activeI18n.t('zines.errors.missingImage'),
        payload.uploadSession
      )

      const updatedRows = await trx
        .from('zines')
        .where('id', zine.id)
        .where('user_id', user.id)
        .where('version', expectedVersion)
        .update({
          title: parsed.title(),
          locale: payload.locale !== undefined ? payload.locale : zine.locale,
          version: nextVersion,
          document: parsed.toJson(),
          element_count: parsed.elementCount(),
          filled_page_count: parsed.filledPageCount(),
          cover_key: nextCoverKey,
          updated_at: now.toSQL(),
        })

      const affected = Number(Array.isArray(updatedRows) ? (updatedRows[0] ?? 0) : updatedRows)
      if (affected === 0) {
        const latest = await Zine.query({ client: trx })
          .where('id', zine.id)
          .where('userId', user.id)
          .firstOrFail()
        throw new ZineConflictException(latest.version, latest.updatedAt.toISO()!)
      }

      const removed = Object.keys(zine.document.assets).filter(
        (hash) => !Object.hasOwn(parsed.toValue().assets, hash)
      )
      const shared = await ZineAsset.startFileGracePeriod(zine, removed, trx)
      await ZineAsset.releaseUnused(user.id, shared, trx)
      // An undo can replace an exclusive image at the cap. Charge only the final document.
      await ZineAsset.checkSpace(
        user,
        before,
        activeI18n.t('zines.errors.storageQuotaExceeded'),
        trx
      )

      if (uploadedCover && previousCoverKey && previousCoverKey !== uploadedCover.key) {
        trx.after('commit', () =>
          new ZineImage(previousCoverKey).deleteQuietly('failed to delete old zine cover')
        )
      }
    })

    Object.assign(zine, {
      title: parsed.title(),
      version: nextVersion,
      elementCount: parsed.elementCount(),
      filledPageCount: parsed.filledPageCount(),
      coverKey: nextCoverKey,
      updatedAt: now,
    })

    if (new ClientConnection(ctx).expectsJson()) {
      return serialize(ZineTransformer.transform(zine).useVariant('forSaveResult'))
    }

    session.flash('success', activeI18n.t('zines.flash.renamed'))
    return response.redirect().back()
  }

  async destroy({ auth, bouncer, params, request, response, session }: HttpContext) {
    const { locale: requestedLocale } = await request.validateUsing(zineLocaleValidator)
    const locale = new RequestLocale(requestedLocale)
    const user = auth.getUserOrFail()
    const zine = await ZineAsset.writeTransaction(async (trx) => {
      const current = await Zine.query({ client: trx })
        .where('userId', user.id)
        .where('id', params.id)
        .preload('publication')
        .firstOrFail()
      await bouncer.with(ZinePolicy).authorize('delete', current)

      const keysToDelete = [
        current.coverKey,
        current.publication?.coverKey,
        current.publication?.ogImageKey,
      ].filter((key): key is string => Boolean(key))

      const hashes = [
        ...Object.keys(current.document.assets),
        ...Object.keys(current.publication?.document.assets ?? {}),
      ]
      // Deletion clears the owned files' zine_id. Update them while the link still exists.
      const shared = await ZineAsset.startFileGracePeriod(current, hashes, trx)
      await current.delete()
      await ZineAsset.releaseUnused(user.id, shared, trx)

      if (keysToDelete.length > 0) {
        trx.after('commit', async () => {
          await Promise.all(
            keysToDelete.map((key) =>
              new ZineImage(key).deleteQuietly('failed to delete zine cover after destroy')
            )
          )
        })
      }
      return current
    })

    const posthog = await app.container.make('posthog')
    posthog?.capture({
      distinctId: String(user.id),
      event: 'zine_cloud_deleted',
      properties: {
        app: 'fanzines',
        surface: 'server',
        format: zine.format,
        paper_size: zine.paperSize,
        was_published: Boolean(zine.publication?.isPubliclyReadable()),
      },
    })

    session.flash('success', locale.i18n().t('zines.flash.deleted'))
    return locale.redirect(response, 'zines.index')
  }
}
