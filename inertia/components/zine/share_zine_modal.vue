<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { usePage } from '@inertiajs/vue3'
import { useRouter } from '@adonisjs/inertia/vue'
import { client } from '~/client'
import type { Data } from '@generated/data'
import LocalizedLink from '~/components/localized_link.vue'
import { useFanzineFile } from '~/composables/use_fanzine_file'
import Icon from '~/components/ui/icon.vue'
import Modal from '~/components/ui/modal.vue'
import ReplaceConfirmModal from '~/components/zine/replace_confirm_modal.vue'
import ZineToggle from '~/components/zine/zine_toggle.vue'
import { useCloudZine } from '~/composables/use_cloud_zine'
import { buildJsonHeaders } from '~/utils/http'
import { useZineAnalytics } from '~/composables/use_zine_analytics'
import { useI18n } from '~/composables/use_i18n'
import { useLocalizedRoute } from '~/composables/use_localized_route'
import { useZineStore } from '~/composables/use_zine_store'
import { useZineToast } from '~/composables/use_zine_toast'
import { renderCoverPreview } from '~/utils/fanzine_browser'
import { renderOgCardPng } from '~/utils/render_og_card'

const emit = defineEmits<{ published: [] }>()
const open = defineModel<boolean>('open', { required: true })

const { state, captureSnapshot, hasPendingImages } = useZineStore()
const {
  cloudZineId,
  cloudPublication,
  cloudVersion,
  failedSave,
  conflictInfo,
  hasUnpublishedChanges,
  saveStatus,
  saveToCloud,
  isSaving,
  setPublication,
} = useCloudZine()
const { t } = useI18n()
const { exportFanzine, isExportingFile } = useFanzineFile()
const storageFailure = ref(false)
const router = useRouter()
const { localizedZineEditVisit } = useLocalizedRoute()
const toast = useZineToast()
const page = usePage()
const { trackZineEvent, trackZineException } = useZineAnalytics()

const titleInput = ref('')
const descriptionInput = ref('')
const authorInput = ref('')
const allowDownload = ref(false)
const isPublishing = ref(false)
const isUnpublishing = ref(false)
const errorMessage = ref<string | null>(null)
const copied = ref(false)
const staleReview = ref(false)
const review = ref<{ id: number; version: number; revision: number } | null>(null)
let reviewAfterSave = false

const isLive = computed(() => Boolean(cloudPublication.value?.isPubliclyReadable))
const isTakenDown = computed(() => Boolean(cloudPublication.value?.isTakenDown))
const needsResolution = computed(() => failedSave.value?.asCopy || conflictInfo.value)

watch(open, (isOpen) => {
  reviewAfterSave = false
  review.value = null
  if (!isOpen) return
  staleReview.value = false
  trackZineEvent('zine_share_opened', { published: isLive.value })
  storageFailure.value = false
  errorMessage.value = null
  copied.value = false
  titleInput.value = cloudPublication.value?.title || state.value.documentMeta?.title || ''
  descriptionInput.value = cloudPublication.value?.description ?? ''
  authorInput.value = cloudPublication.value?.authorName ?? page.props.user?.fullName ?? ''
  allowDownload.value = cloudPublication.value?.allowDownloadFanzine ?? false
})

function reviewCurrentVersion() {
  if (!cloudZineId.value) return
  open.value = false
  router.visit(localizedZineEditVisit(cloudZineId.value))
}

async function preparePublication() {
  const id = cloudZineId.value
  if (!id || needsResolution.value || isPublishing.value || isUnpublishing.value) return
  storageFailure.value = false
  errorMessage.value = null
  if (hasPendingImages.value) {
    errorMessage.value = t('editor.file.errors.imagesLoading')
    return
  }
  if (saveStatus.value !== 'saved') {
    reviewAfterSave = true
    const saved = await saveToCloud({ mode: 'publish', silent: true })
    if (!reviewAfterSave) return
    reviewAfterSave = false
    if (!saved) {
      storageFailure.value = Boolean(
        failedSave.value?.imageFailure || failedSave.value?.quota === 'images'
      )
      errorMessage.value = t(
        failedSave.value?.quota === 'images'
          ? 'zines.recovery.imageLimit'
          : 'zines.errors.saveFailed'
      )
      return
    }
  }
  if (!open.value || cloudZineId.value !== id || saveStatus.value !== 'saved') return
  review.value = {
    id,
    version: cloudVersion.value,
    revision: cloudPublication.value?.revision ?? 0,
  }
}

function reviewIsCurrent() {
  return (
    review.value?.id === cloudZineId.value &&
    saveStatus.value === 'saved' &&
    !hasPendingImages.value &&
    cloudVersion.value === review.value.version &&
    (cloudPublication.value?.revision ?? 0) === review.value.revision
  )
}

async function applyPublicationResponse(response: Response, id: number, failureKey: string) {
  if (cloudZineId.value !== id) return
  if (response.status === 409) {
    staleReview.value = true
    return
  }
  if (!response.ok) {
    const error = (await response.json().catch(() => null)) as {
      code?: string
      reason?: string
      quota?: string
    } | null
    storageFailure.value = error?.reason === 'missingImage' || error?.quota === 'images'
    if (storageFailure.value) {
      errorMessage.value = t(
        error?.quota === 'images' ? 'zines.recovery.imageLimit' : 'zines.share.missingImage'
      )
      return
    }
    errorMessage.value = t(
      error?.code === 'E_ZINE_TAKEN_DOWN' ? 'zines.share.takenDownBody' : failureKey
    )
    return
  }
  const { data } = (await response.json()) as { data: Data.ZinePublication.Variants['forSharing'] }
  if (cloudZineId.value !== id) return
  setPublication(data)
  return data
}

async function handlePublish() {
  if (!review.value || isPublishing.value || isUnpublishing.value || isTakenDown.value) return
  const { id, version, revision } = review.value
  isPublishing.value = true
  storageFailure.value = false
  errorMessage.value = null

  try {
    if (!reviewIsCurrent()) {
      staleReview.value = true
      return
    }

    const form = new FormData()
    form.append('expectedVersion', String(version))
    form.append('expectedRevision', String(revision))
    form.append('title', titleInput.value.trim())
    form.append('description', descriptionInput.value.trim())
    form.append('authorName', authorInput.value.trim())
    form.append('allowDownloadFanzine', allowDownload.value ? 'true' : 'false')
    const snapshot = { ...state.value, ...captureSnapshot() }
    const [cover, ogPng] = await Promise.all([
      renderCoverPreview(snapshot),
      renderOgCardPng(snapshot, {
        title: titleInput.value.trim() || state.value.documentMeta?.title || t('zines.untitled'),
        authorName: authorInput.value.trim() || null,
        badgeText: t('reader.ogBadge'),
      }),
    ])

    if (!reviewIsCurrent()) {
      staleReview.value = true
      return
    }
    if (cover) {
      const ext = cover.mimeType === 'image/png' ? 'png' : 'webp'
      form.append('cover', new Blob([cover.bytes], { type: cover.mimeType }), `cover.${ext}`)
    }
    if (ogPng) {
      form.append('ogImage', new Blob([ogPng], { type: 'image/png' }), 'og.png')
    }

    const response = await fetch(client.urlFor('zine_publications.store', { zine_id: id }), {
      method: 'POST',
      credentials: 'same-origin',
      headers: buildJsonHeaders(),
      body: form,
    })

    const wasLive = isLive.value
    const publication = await applyPublicationResponse(response, id, 'zines.share.publishFailed')
    if (!publication) return
    if (!wasLive && publication.isPubliclyReadable) emit('published')
    toast.add({
      title: wasLive ? t('zines.share.updatedToast') : t('zines.share.publishedToast'),
    })
  } catch (error) {
    trackZineException(error, {
      error_source: 'zine_publish',
      was_live: isLive.value,
    })
    errorMessage.value = t('zines.share.publishFailed')
  } finally {
    isPublishing.value = false
    review.value = null
  }
}

async function handleUnpublish() {
  const id = cloudZineId.value
  const publication = cloudPublication.value
  if (isPublishing.value || isUnpublishing.value || !id || !publication?.isPubliclyReadable) return
  reviewAfterSave = false
  isUnpublishing.value = true
  storageFailure.value = false
  errorMessage.value = null

  try {
    const response = await fetch(client.urlFor('zine_publications.destroy', { zine_id: id }), {
      method: 'DELETE',
      credentials: 'same-origin',
      headers: { ...buildJsonHeaders(), 'Content-Type': 'application/json' },
      body: JSON.stringify({ expectedRevision: publication.revision }),
    })

    const result = await applyPublicationResponse(response, id, 'zines.share.unpublishFailed')
    if (result && !result.isTakenDown) toast.add({ title: t('zines.share.unpublishedToast') })
  } catch (error) {
    trackZineException(error, {
      error_source: 'zine_unpublish',
    })
    errorMessage.value = t('zines.share.unpublishFailed')
  } finally {
    isUnpublishing.value = false
  }
}

let copiedTimer: number | null = null

onBeforeUnmount(() => {
  if (copiedTimer !== null) window.clearTimeout(copiedTimer)
})

async function copyLink() {
  const publication = cloudPublication.value
  if (!publication?.shareUrl) return
  try {
    await navigator.clipboard.writeText(publication.shareUrl)
    trackZineEvent('zine_share_link_copied', { zine_id: publication.zineId })
    copied.value = true
    toast.add({ title: t('zines.share.linkCopied') })
    if (copiedTimer !== null) window.clearTimeout(copiedTimer)
    copiedTimer = window.setTimeout(() => {
      copied.value = false
      copiedTimer = null
    }, 2000)
  } catch {
    toast.add({ color: 'error', title: t('zines.share.copyFailed') })
  }
}
</script>

<template>
  <Modal
    v-model:open="open"
    :title="t('zines.share.title')"
    overlay-class="share-modal-overlay"
    content-class="share-modal-card ed-light"
  >
    <div class="share-head">
      <div>
        <h3 class="share-title">{{ t('zines.share.title') }}</h3>
        <p class="share-subtitle">{{ t('zines.share.subtitle') }}</p>
      </div>
      <button
        type="button"
        class="share-close"
        :aria-label="t('zines.actions.close')"
        @click="open = false"
      >
        <Icon name="i-lucide-x" aria-hidden="true" />
      </button>
    </div>

    <div v-if="isTakenDown" class="share-alert is-danger" role="alert">
      <Icon name="i-lucide-shield-alert" aria-hidden="true" />
      <div>
        <strong>{{ t('zines.share.takenDownTitle') }}</strong>
        <p>{{ cloudPublication?.moderationReason || t('zines.share.takenDownBody') }}</p>
      </div>
    </div>

    <template v-else-if="staleReview">
      <p class="share-error" role="alert">{{ t('zines.share.staleReview') }}</p>
      <div class="share-actions">
        <button type="button" class="ed-btn-primary" @click="reviewCurrentVersion">
          {{ t('zines.share.reviewCurrent') }}
        </button>
      </div>
    </template>

    <template v-else>
      <div v-if="isLive && cloudPublication" class="share-link-box" data-testid="share-link-box">
        <div class="share-link-meta">
          <span class="share-pill is-live">{{ t('zines.share.unlistedBadge') }}</span>
          <span v-if="hasUnpublishedChanges" class="share-pill is-warn">
            {{ t('zines.status.unpublishedChanges') }}
          </span>
        </div>

        <div class="share-url-row">
          <input
            type="text"
            readonly
            :value="cloudPublication.shareUrl"
            class="share-url-input"
            :aria-label="t('zines.share.linkLabel')"
            data-testid="share-url-input"
          />
          <button
            type="button"
            class="ed-btn-primary is-small"
            data-testid="copy-share-link"
            @click="copyLink"
          >
            <Icon :name="copied ? 'i-lucide-check' : 'i-lucide-copy'" aria-hidden="true" />
            <span>{{ copied ? t('zines.share.copied') : t('zines.share.copy') }}</span>
          </button>
          <a
            :href="cloudPublication.sharePath"
            target="_blank"
            rel="noopener"
            class="ed-btn-outline"
            :aria-label="t('zines.share.openReader')"
          >
            <Icon name="i-lucide-external-link" aria-hidden="true" />
          </a>
        </div>
      </div>

      <p v-if="needsResolution" class="share-hint" role="status">
        {{ t('zines.share.resolveSave') }}
      </p>
      <div v-else class="share-form">
        <div class="share-field">
          <label for="share-title-input">{{ t('zines.share.fields.title') }}</label>
          <input
            id="share-title-input"
            v-model="titleInput"
            type="text"
            maxlength="200"
            :placeholder="t('zines.untitled')"
          />
        </div>

        <div class="share-field">
          <label for="share-author-input">{{ t('zines.share.fields.author') }}</label>
          <input
            id="share-author-input"
            v-model="authorInput"
            type="text"
            maxlength="120"
            :placeholder="t('zines.share.fields.authorPlaceholder')"
          />
        </div>

        <div class="share-field">
          <label for="share-desc-input">{{ t('zines.share.fields.description') }}</label>
          <textarea
            id="share-desc-input"
            v-model="descriptionInput"
            rows="2"
            maxlength="300"
            :placeholder="t('zines.share.fields.descriptionPlaceholder')"
          />
        </div>

        <div class="share-toggle-row">
          <ZineToggle v-model="allowDownload">
            {{ t('zines.share.fields.allowDownload') }}
          </ZineToggle>
          <p class="share-hint">{{ t('zines.share.fields.allowDownloadHint') }}</p>
        </div>

        <p class="share-privacy-note">
          <Icon name="i-lucide-eye" aria-hidden="true" />
          <span>{{ t('zines.share.unlistedHint') }}</span>
        </p>
      </div>
      <p v-if="errorMessage" role="alert" class="share-error">{{ errorMessage }}</p>

      <div class="share-actions">
        <template v-if="storageFailure">
          <LocalizedLink to="zines" target="_blank" rel="noopener">{{
            t('zines.recovery.manage')
          }}</LocalizedLink>
          <button
            type="button"
            class="ed-btn-outline"
            :disabled="isExportingFile"
            @click="exportFanzine('cloud_recovery')"
          >
            {{ t('reader.actions.downloadFanzine') }}
          </button>
        </template>
        <button
          v-if="isLive"
          type="button"
          class="share-unpublish-btn"
          :disabled="isUnpublishing || isPublishing"
          data-testid="unpublish-zine-btn"
          @click="handleUnpublish"
        >
          {{ isUnpublishing ? t('zines.share.unpublishing') : t('zines.share.unpublish') }}
        </button>

        <button
          v-if="!needsResolution"
          type="button"
          class="ed-btn-primary"
          :disabled="isPublishing || isUnpublishing || isSaving"
          data-testid="publish-zine-btn"
          @click="preparePublication"
        >
          <Icon
            :name="isPublishing ? 'i-lucide-loader-circle' : 'i-lucide-globe'"
            :class="{ 'ed-spinning': isPublishing }"
            aria-hidden="true"
          />
          <span>
            {{
              isPublishing
                ? t('zines.share.publishing')
                : storageFailure
                  ? t('zines.recovery.retry')
                  : isLive
                    ? t('zines.share.updateSnapshot')
                    : t('zines.share.publish')
            }}
          </span>
        </button>
      </div>
    </template>
  </Modal>

  <ReplaceConfirmModal
    :open="Boolean(review)"
    :badge="t('zines.share.unlistedBadge')"
    :title="
      t(isLive ? 'zines.share.updateReview' : 'zines.share.publishReview', {
        version: review?.version ?? cloudVersion,
      })
    "
    :body="
      t(isLive ? 'zines.share.updateBody' : 'zines.share.publishBody', {
        title: titleInput.trim() || t('zines.untitled'),
      })
    "
    :cancel-label="t('zines.actions.cancel')"
    :confirm-label="
      t(
        isPublishing
          ? 'zines.share.publishing'
          : isLive
            ? 'zines.share.confirmUpdate'
            : 'zines.share.confirmPublish'
      )
    "
    :busy="isPublishing"
    @cancel="review = null"
    @confirm="handlePublish"
  />
</template>

<style scoped>
.share-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 16px;
}

.share-title {
  margin: 0;
  font-family: var(--mc-font-display);
  font-size: 20px;
  font-weight: 700;
}

.share-subtitle {
  margin: 4px 0 0;
  color: var(--mc-muted);
  font-size: 13.5px;
  line-height: 1.45;
}

.share-close {
  display: grid;
  width: 32px;
  height: 32px;
  place-items: center;
  border: 0;
  border-radius: 4px;
  background: transparent;
  color: var(--mc-muted);
}

.share-close:hover {
  background: var(--mc-surface);
  color: var(--mc-ink);
}

.share-link-box {
  display: flex;
  flex-direction: column;
  gap: 10px;
  margin-bottom: 16px;
  padding: 12px;
  border: 1px solid var(--mc-line);
  border-radius: 6px;
  background: var(--mc-surface);
}

.share-link-meta {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.share-pill {
  padding: 2px 8px;
  border-radius: 999px;
  font-family: var(--mc-font-mono);
  font-size: 11px;
  font-weight: 600;
}

.share-pill.is-live {
  background: #e3f4ec;
  color: #165c42;
}

.share-pill.is-warn {
  background: #fff2e8;
  color: #b54708;
}

.share-url-row {
  display: flex;
  align-items: center;
  gap: 6px;
}

.share-url-input {
  flex: 1;
  min-width: 0;
  padding: 7px 10px;
  border: 1px solid var(--mc-line);
  border-radius: 4px;
  background: var(--mc-bg);
  font-family: var(--mc-font-mono);
  font-size: 12px;
}

.share-form {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.share-field {
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.share-field label {
  font-size: 12.5px;
  font-weight: 600;
}

.share-field input,
.share-field textarea {
  width: 100%;
  padding: 8px 10px;
  border: 1px solid var(--mc-line);
  border-radius: 4px;
  background: var(--mc-bg);
  font-size: 14px;
}

.share-field input:focus,
.share-field textarea:focus {
  border-color: var(--mc-ink);
  outline: none;
}

.share-toggle-row {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding-top: 4px;
}

.share-hint {
  margin: 0;
  color: var(--mc-muted);
  font-size: 12px;
  line-height: 1.4;
}

.share-privacy-note {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  margin: 4px 0 0;
  padding: 10px 12px;
  border-radius: 6px;
  background: var(--mc-surface);
  color: var(--mc-muted);
  font-size: 12.5px;
  line-height: 1.45;
}

.share-privacy-note .iconify {
  flex: none;
  width: 15px;
  height: 15px;
  margin-top: 2px;
}

.share-alert.is-danger {
  display: flex;
  gap: 10px;
  padding: 12px;
  border-radius: 6px;
  background: #fef3f2;
  color: #b42318;
  font-size: 13.5px;
}

.share-error {
  margin: 0;
  color: #b42318;
  font-size: 13px;
}

.share-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: flex-end;
  gap: 10px;
  margin-top: 18px;
  padding-top: 14px;
  border-top: 1px solid var(--mc-line);
}

.share-unpublish-btn {
  margin-right: auto;
  padding: 8px 12px;
  border: 1px solid #f0c9c6;
  border-radius: 4px;
  background: transparent;
  color: #b42318;
  font-size: 13px;
  font-weight: 600;
}

.share-unpublish-btn:hover:not(:disabled) {
  background: #fef3f2;
}
</style>

<style>
.share-modal-overlay {
  background: rgb(11 10 9 / 58%);
}

.share-modal-card {
  width: min(500px, 100%);
  max-height: calc(100dvh - 32px);
  overflow-y: auto;
  padding: 24px;
  border: 1px solid var(--mc-line);
  border-radius: 8px;
  background: var(--mc-bg);
  color: var(--mc-ink);
  box-shadow: 0 24px 60px rgb(8 20 16 / 38%);
}
</style>
