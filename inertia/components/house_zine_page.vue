<script setup lang="ts">
import { useI18n } from '~/composables/use_i18n'

export type HousePageNumber = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8

withDefaults(
  defineProps<{
    pageNumber: HousePageNumber
    flipped?: boolean
    scale?: 'sheet' | 'reader' | 'featured'
  }>(),
  {
    flipped: false,
    scale: 'sheet',
  }
)

const { t } = useI18n()

const IMPOSITION_TOP = ['5', '4', '3', '2'] as const
const IMPOSITION_BOTTOM = ['6', '7', '8', '1'] as const
</script>

<template>
  <article
    class="hz-page"
    :class="[
      `is-p${pageNumber}`,
      `is-scale-${scale}`,
      {
        'is-flipped': flipped,
        'is-orange': pageNumber === 6,
        'is-mat': pageNumber === 8,
      },
    ]"
  >
    <!-- Page 1: Front Cover -->
    <template v-if="pageNumber === 1">
      <div class="hz-photo-wrap">
        <img
          src="/images/house/cover.webp"
          :alt="t('home.houseZine.p1PhotoAlt')"
          width="960"
          height="1708"
          loading="eager"
          fetchpriority="high"
          decoding="async"
        />
      </div>
      <div class="hz-band">
        <p class="hz-title hz-title-cover">{{ t('home.houseZine.p1Title') }}</p>
        <p class="hz-meta">{{ t('home.houseZine.p1Footer') }}</p>
      </div>
    </template>

    <!-- Page 2: One sheet, eight pages -->
    <template v-else-if="pageNumber === 2">
      <div class="hz-padded">
        <span class="hz-folio">02</span>
        <p class="hz-title hz-title-lg">{{ t('home.houseZine.p2Title') }}</p>
        <p class="hz-body">{{ t('home.houseZine.p2Body') }}</p>
        <span class="hz-spacer" aria-hidden="true" />
        <span class="hz-meta">{{ t('home.houseZine.p2Spec') }}</span>
      </div>
    </template>

    <!-- Page 3: Pick a template -->
    <template v-else-if="pageNumber === 3">
      <div class="hz-padded">
        <span class="hz-folio">03</span>
        <p class="hz-title hz-title-lg">{{ t('home.houseZine.p3Title') }}</p>
        <p class="hz-body">{{ t('home.houseZine.p3Body') }}</p>
        <span class="hz-spacer" aria-hidden="true" />
        <div class="hz-mini-covers" aria-hidden="true">
          <span class="hz-mini-cover is-accent" />
          <span class="hz-mini-cover is-photo">
            <img
              src="/images/house/arch.webp"
              alt=""
              width="480"
              height="640"
              loading="lazy"
              decoding="async"
            />
          </span>
          <span class="hz-mini-cover is-mat" />
        </div>
      </div>
    </template>

    <!-- Page 4: Add photos & text -->
    <template v-else-if="pageNumber === 4">
      <div class="hz-photo-wrap">
        <img
          src="/images/house/market.webp"
          :alt="t('home.houseZine.p4PhotoAlt')"
          width="1040"
          height="832"
          loading="lazy"
          decoding="async"
        />
      </div>
      <div class="hz-band">
        <p class="hz-title hz-title-sm">{{ t('home.houseZine.p4Title') }}</p>
        <p class="hz-body">{{ t('home.houseZine.p4Body') }}</p>
      </div>
    </template>

    <!-- Page 5: Automatic imposition -->
    <template v-else-if="pageNumber === 5">
      <div class="hz-padded">
        <span class="hz-folio">05</span>
        <p class="hz-title hz-title-md">{{ t('home.houseZine.p5Title') }}</p>
        <p class="hz-body">{{ t('home.houseZine.p5Body') }}</p>
        <span class="hz-spacer" aria-hidden="true" />
        <div class="hz-scheme" aria-hidden="true">
          <div class="hz-scheme-row">
            <span v-for="num in IMPOSITION_TOP" :key="num" class="hz-scheme-cell is-upside-down">
              <span>{{ num }}</span>
            </span>
          </div>
          <div class="hz-scheme-row">
            <span v-for="num in IMPOSITION_BOTTOM" :key="num" class="hz-scheme-cell">
              <span>{{ num }}</span>
            </span>
          </div>
        </div>
      </div>
    </template>

    <!-- Page 6: Orange print/fold/cut -->
    <template v-else-if="pageNumber === 6">
      <div class="hz-padded">
        <span class="hz-folio is-dark">06</span>
        <p class="hz-title hz-title-lg">{{ t('home.houseZine.p6Title') }}</p>
        <span class="hz-spacer" aria-hidden="true" />
        <ol class="hz-steps">
          <li class="hz-step">
            <span class="hz-step-letter">a</span>
            <span class="hz-step-label">{{ t('home.houseZine.p6StepA') }}</span>
          </li>
          <li class="hz-step">
            <span class="hz-step-letter">b</span>
            <span class="hz-step-label">{{ t('home.houseZine.p6StepB') }}</span>
          </li>
          <li class="hz-step">
            <span class="hz-step-letter">c</span>
            <span class="hz-step-label">{{ t('home.houseZine.p6StepC') }}</span>
          </li>
        </ol>
      </div>
    </template>

    <!-- Page 7: Leave it at a bar -->
    <template v-else-if="pageNumber === 7">
      <div class="hz-photo-wrap">
        <img
          src="/images/house/bar.webp"
          :alt="t('home.houseZine.p7PhotoAlt')"
          width="960"
          height="768"
          loading="lazy"
          decoding="async"
        />
      </div>
      <div class="hz-band">
        <p class="hz-title hz-title-sm">{{ t('home.houseZine.p7Title') }}</p>
        <p class="hz-body">{{ t('home.houseZine.p7Body') }}</p>
      </div>
    </template>

    <!-- Page 8: Back cover -->
    <template v-else>
      <div class="hz-padded">
        <span class="hz-folio is-on-mat">08</span>
        <span class="hz-spacer" aria-hidden="true" />
        <p class="hz-title hz-title-xl">{{ t('home.houseZine.p8Title') }}</p>
        <p class="hz-url">fanzines.app</p>
        <p class="hz-body is-on-mat">{{ t('home.houseZine.p8Body') }}</p>
      </div>
    </template>
  </article>
</template>

<style scoped>
.hz-page {
  container-type: inline-size;
  display: flex;
  width: 100%;
  height: 100%;
  flex-direction: column;
  overflow: hidden;
  background: #ffffff;
  color: var(--mc-ink);
  font-family: var(--mc-font-ui);
  user-select: none;
}

.hz-page.is-flipped {
  transform: rotate(180deg);
}

.hz-page.is-orange {
  background: var(--mc-accent);
  color: var(--mc-ink);
}

.hz-page.is-mat {
  background: var(--mc-mat);
  color: var(--mc-mat-text);
}

.hz-padded {
  display: flex;
  flex: 1;
  min-height: 0;
  flex-direction: column;
  gap: 4.5cqi;
  padding: 7.5cqi;
}

.hz-photo-wrap {
  flex: 1;
  min-height: 0;
  overflow: hidden;
  background: var(--mc-surface);
}

.hz-photo-wrap img {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.hz-band {
  display: flex;
  flex: none;
  flex-direction: column;
  gap: 2.5cqi;
  padding: 5.8cqi 7.5cqi;
  background: #ffffff;
}

.hz-folio {
  color: var(--mc-muted);
  font-family: var(--mc-font-mono);
  font-size: 3.8cqi;
  line-height: 1.1;
}

.hz-folio.is-dark {
  color: var(--mc-ink);
}

.hz-folio.is-on-mat {
  color: var(--mc-mat-muted);
}

.hz-title {
  margin: 0;
  font-family: var(--mc-font-display);
  font-weight: 700;
  letter-spacing: -0.025em;
  line-height: 1.03;
}

.hz-title-cover {
  font-size: 9cqi;
}

.hz-title-sm {
  font-size: 8.4cqi;
}

.hz-title-md {
  font-size: 9.2cqi;
}

.hz-title-lg {
  font-size: 10.4cqi;
}

.hz-title-xl {
  font-size: 12.6cqi;
  color: var(--mc-mat-text);
}

.hz-body {
  margin: 0;
  color: var(--mc-ink);
  font-size: 4.65cqi;
  line-height: 1.42;
}

.hz-body.is-on-mat {
  color: var(--mc-mat-muted);
}

.hz-meta {
  color: var(--mc-muted);
  font-family: var(--mc-font-mono);
  font-size: 3.6cqi;
  line-height: 1.2;
}

.hz-url {
  margin: 0;
  color: var(--mc-accent-on-mat);
  font-family: var(--mc-font-mono);
  font-size: 4.6cqi;
  line-height: 1.2;
}

.hz-spacer {
  flex: 1;
  min-height: 2cqi;
}

.hz-mini-covers {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 3cqi;
}

.hz-mini-cover {
  display: block;
  aspect-ratio: 3 / 4.1;
  overflow: hidden;
  border-radius: 1px;
}

.hz-mini-cover.is-accent {
  background: var(--mc-accent);
}

.hz-mini-cover.is-mat {
  background: var(--mc-mat);
}

.hz-mini-cover.is-photo img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.hz-scheme {
  display: flex;
  flex-direction: column;
  border: 1px solid var(--mc-ink);
}

.hz-scheme-row {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
}

.hz-scheme-row + .hz-scheme-row {
  border-top: 1px solid var(--mc-ink);
}

.hz-scheme-cell {
  display: grid;
  place-items: center;
  aspect-ratio: 1.55 / 1;
  font-family: var(--mc-font-mono);
  font-size: 3.8cqi;
  color: var(--mc-ink);
}

.hz-scheme-cell + .hz-scheme-cell {
  border-left: 1px solid var(--mc-ink);
}

.hz-scheme-cell.is-upside-down span {
  display: inline-block;
  transform: rotate(180deg);
}

.hz-steps {
  display: flex;
  flex-direction: column;
}

.hz-step {
  display: flex;
  align-items: baseline;
  gap: 3.5cqi;
  padding-block: 2.6cqi;
  border-top: 1px solid rgb(21 23 22 / 35%);
}

.hz-step-letter {
  flex: none;
  font-family: var(--mc-font-mono);
  font-size: 4.1cqi;
  color: var(--mc-ink);
}

.hz-step-label {
  font-size: 5cqi;
  font-weight: 600;
  line-height: 1.25;
  color: var(--mc-ink);
}
</style>
