# Codebase Design Audit & Deepening Plan

This document audits the Fanzines codebase (AdonisJS 7 + Lucid + Inertia Vue 3) using the **deep modules** vocabulary:

- **Module**: anything with an interface and an implementation (function, class, file cluster, or tier-spanning slice).
- **Interface**: everything a caller must know to use a module correctly—types, invariants, ordering constraints, error modes, configuration, and performance characteristics.
- **Implementation**: the body of code inside a module.
- **Depth**: leverage at the interface—how much behaviour a caller or test exercises per unit of interface it must learn.
- **Seam**: the location where a module's interface lives and where behaviour can vary without editing callers.
- **Adapter**: a concrete implementation that satisfies an interface at a seam. One adapter is a hypothetical seam; two adapters make a real seam.
- **Leverage** / **Locality**: what callers and maintainers gain from depth—fix once, fixed everywhere.

---

## 1. Executive Summary & Module Map

The codebase has a **strong, genuinely deep pure-domain core** on both backend and frontend, and almost no gratuitous single-adapter pass-through wrappers. Backend functional tests also test at the right outer seams (real SQLite + `drive.fake('fs')` via HTTP and Ace commands).

Depth breaks down in the **orchestration middle**:
- **Frontend (`inertia/`)**: 16 module-global composables and utils (~3,660 lines) split document state, undo history, Blob URL lifetime, local IndexedDB drafts, cloud autosave, and guest/remix handoffs across `zine_editor.vue` (2,621 lines), 4 global callback registries, 5 competing undo systems, and raw HTTP in `share_zine_modal.vue`. All 27 composables have `0` fast unit tests in `inertia/tests/`.
- **Backend (`app/`)**: Multi-step protocols and cross-cutting rules leak across controllers, models, and commands—most notably `ZineAsset` + Drive transactional cleanup (producing a live drift bug in `ZineDuplicatesController`), `locales.ts` route branching (28 duplicated sites), `ZineImage` security headers & R2 env branching, `PostHog` tracking boilerplate, and `config/app.ts` importing `#config/billing`.

### Already Deep & Clean (Do Not Churn)

| Area | Modules | Why It Works |
| --- | --- | --- |
| Isomorphic fanzine core | `shared/fanzine/document.ts`, `shared/fanzine/image_mime.ts`, `app/fanzine/fanzine_document.ts` | Small interface (`parse`, `detect`), rich canonicalization & security validation hidden inside. |
| Binary image codecs | `app/fanzine/image_payload.ts` (implementation) | Deep PNG/GIF/JPEG/WebP/AVIF dimension parsers & lossless EXIF/metadata strippers (only its factory interface needs tightening). |
| Billing & pricing core | `app/pricing/pro_pricing.ts`, `app/models/user_entitlement.ts` (core math), `app/services/polar_gateway_service.ts` + `FakePolarGatewayService` | Clean two-adapter external seam; deterministic clock-injectable entitlement math; self-contained regional pricing. |
| Frontend pure utils | `inertia/utils/fanzine_format.ts`, `zip.ts`, `zine_fonts.ts`, `zine_analytics_client.ts`, `image_filters.ts`, `page_background.ts`, `zine_layout.ts`, `zine_shapes.ts` | High leverage, injectable seams (`EnsureFontOptions`, `resolveAsset`, `loadClient`), exhaustive Node Japa unit tests. |
| Backend test strategy | `tests/functional/*`, `tests/unit/fanzine_domain.spec.ts` | Tests assert observable outcomes across real HTTP/Ace/domain interfaces rather than layering unit tests on shallow wrappers. |

---

## 2. Ranked Deepening Backlog

### Priority 1 — Frontend Persistence, Draft Lifecycle & Cloud Sync Cluster
- **Modules (~1,280 lines + 3 leaky callers):** `inertia/utils/draft_transaction.ts`, `draft_session.ts`, `local_draft_idb.ts`, `cloud_handoff_idb.ts`, `cloud_asset_urls.ts`, `inertia/composables/use_local_draft.ts`, `use_cloud_zine.ts`, `use_cloud_navigation.ts`, plus `zine_editor.vue` (L912–1003), `share_zine_modal.vue` (L8, L57–146), `layouts/fanzines.vue`, `pages/zines/show.vue`.
- **Diagnosis:**
  - `zine_editor.vue` manually orchestrates startup order (`resetSession` → `local.recover` → `consumePendingHandoff` → `nextTick` → `local.active` toggle), 4 synchronized `watch` blocks (`deep` save, `pendingTextEdit`, sync `elements` detach, `visibleSaveStatus` → `promoteToCloud`), `visibilitychange`, and 8 manual `pageCanvasRef.value?.commitTextEdit()` calls.
  - `share_zine_modal.vue` imports leaked `buildJsonHeaders` from `use_cloud_zine.ts` and runs raw `fetch('/zines/:id/publication')` + `FormData` directly inside a modal.
  - `local_draft_idb.ts` has an upward import from `use_zine_store.ts`; `clearPendingCloudDraft()` is scattered across 4 callers.
- **Dependencies:** IndexedDB/`localStorage`/`sessionStorage` (**Local-substitutable**); `/zines/*`, `/zine-assets`, `/publication` HTTP (**Remote but owned**); dirty/conflict/promotion state machine (**In-process**).
- **Deepening move:** Merge with Priority 2 into the target `ZineRuntime` + `ZineSession` design in [Section 3](#3-design-it-twice-frontend-document-session--persistence).

### Priority 2 — Frontend Document Session, 5 Competing Undo Systems & Blob URL Refcounting
- **Modules (~2,386 lines):** `inertia/composables/use_zine_store.ts`, `use_design_history.ts`, `use_fanzine_file.ts`, `use_zine_templates.ts`, `use_page_layouts.ts`, `use_zine_element_actions.ts`, `use_zine_image_import.ts`, `inertia/utils/zine_image_cache.ts`.
- **Diagnosis:**
  - **5 separate undo mechanisms** (`use_design_history.ts` `JSON.stringify` deep-watcher, duplicated replace-undo toast machinery in `use_fanzine_file.ts` and `use_zine_templates.ts`, per-stamp watchers in `use_page_layouts.ts`, and `discarded` snapshot in `zine_editor.vue`).
  - **Leaky Blob URL refcounting:** 5 external callers manually call `retainSnapshotObjectUrls` + `release()` in `try/finally` or pass `{ preserveObjectUrls: true }` + manual `revokeSnapshotObjectUrls()`.
  - **4 module-global callback registries** (`registerZineSessionReset`, `registerImageSrcRewrite`, `setActiveReplaceUndoCleanup`, `registerBeforeFanzineExport`) plus an 8-call manual teardown list in `zine_editor.vue` (L1063–1080).
  - Pure element geometry (`paintedBounds`, alignment/fit math) is trapped inside `use_zine_element_actions.ts` with zero unit tests.
- **Dependencies:** Document state, history, geometry (**In-process**); `URL.createObjectURL` / image decode (**Local-substitutable**).
- **Deepening move:** Merge with Priority 1 into `ZineRuntime` + `ZineSession` ([Section 3](#3-design-it-twice-frontend-document-session--persistence)); extract pure geometry into `inertia/utils/zine_layout.ts`.

### Priority 3 — Backend Zine Asset Protocol, Draft Mutations & Transactional Drive Staging
- **Modules:** `app/models/zine_asset.ts`, `app/controllers/zines_controller.ts`, `zine_duplicates_controller.ts`, `zine_assets_controller.ts`, `zine_publications_controller.ts`, `zine_moderations_controller.ts`, `app/services/zine_publishing_service.ts`, `commands/prune_zine_assets.ts`.
- **Diagnosis:**
  - **Leaky multi-step protocols on `ZineAsset`:** callers must call `verifyDocument()` (which secretly clears `releasedAt`), then `checkSpace(user, 0, ...)` *only when `reactivated` is true* and *after* `releaseUnused()`; `ZineAssetsController.store` calls `prepareUpload()` twice + manual `reserve()`; `PruneZineAssets` directly queries/mutates `zine_asset_reservations` and `zine_asset_deletions` while paginating `pruneBatch()`.
  - **Transactional Drive staging duplicated 6 times across 4 files:** only `ZinePublishingService` cleans up if a failure occurs before `trx.after('rollback')` is registered.
  - **Concrete drift bug:** `ZinesController.store` (L113, L154) passes `!limits.isPro` (`canUpgrade`) to `ZineQuotaExceededException`, while `ZineDuplicatesController.store` (L29–31, L71–73) omits it.
  - Publication state transitions (`ACTIVE` / `UNPUBLISHED` / `TAKEN_DOWN` / restore) are split across 3 files; the `PROJECT_IMAGES` SQL CTE is duplicated 3 times in `zine_asset.ts`.
- **Dependencies:** SQLite + Drive `fs` fake (**Local-substitutable**—no fake repo port needed).
- **Deepening move:** Extract a shared transactional Drive staging helper and deepen `ZineAsset` / draft mutation / publication transition modules behind complete operations (`uploadAsset`, `syncDocumentAssets`, `pruneOrphans`, `create`/`save`/`duplicate`/`delete`, `publish`/`unpublish`/`takeDown`/`restore`). Keep existing HTTP/Ace functional tests as the test surface and add a regression test for duplicate-at-quota `canUpgrade`.

### Priority 4 — Backend Locale Resolution & Localized Routing
- **Module:** `app/values/locales.ts`.
- **Diagnosis:** Exports raw data with zero operations. `x in LOCALE_BY_CODE ? x : DEFAULT_LOCALE` is duplicated at **13 sites across 12 files**; `locale === DEFAULT_LOCALE ? route : 'localized.' + route` is duplicated at **15 sites across 8 files** (7 times in `social_auth_controller.ts`). `InertiaMiddleware` maintains 5 manual `Set`s pairing `X` and `localized.X`; `app/validators/social_auth.ts:6` hardcodes the locale enum literal.
- **Dependencies:** **In-process**.
- **Deepening move:** Turn `locales.ts` into a deep pattern object (`Locale.from`, `Locale.parse`, `.routeName(base)`, `.url(base, params?)`, `baseRouteName(name)`, `LOCALE_CODES`).

### Priority 5 — Frontend Rendering & Export Pipeline
- **Modules:** `inertia/utils/render_zine.ts`, `render_page.ts`, `render_sheet.ts`, `render_og_card.ts`, `export_pdf.ts`, `export_social.ts`, `fanzine_browser.ts`, `inertia/composables/use_zine_export.ts`, plus `pages/zines/show.vue`, `home.vue`, `templates.vue`.
- **Diagnosis:**
  - `getPageElements` is duplicated in **8 files**; `canvas.toBlob` → bytes in **4 files**; `render_page.ts` imports `createOffscreenContainer` sideways from `render_sheet.ts`.
  - **Concrete bugs/leaks:** `export_pdf.ts` (L135–206) omits `canvas.width = 0; canvas.height = 0` cleanup (leaking memory on multi-page digital PDFs); `pages/zines/show.vue:22` statically imports `exportZinePdf`, eagerly bundling `jspdf` on public reader pages and bypassing `use_zine_export.ts`'s WebKit retry loader.
  - Exporters trigger `pdf.save()` / `triggerBlobDownload()` as side effects and hard-import Konva renderers, preventing unit tests of export assembly.
- **Dependencies:** Imposition/layout math (**In-process**); Canvas/Konva/jsPDF (**Local-substitutable / True external**).
- **Deepening move:** Merge `render_zine` + `render_page` + `render_sheet` + shared `canvasToBytes` / `getPageElements` / `withCanvas` disposal into `zine_renderer.ts`. Expose one lazy-loaded `export_zine.ts` facade with pure result-returning builders (`buildPrintPdfBlob`, `buildDigitalPdfBlob`, `buildSocialCarouselZipBytes`) taking an injectable renderer seam.

### Priority 6 — Server-Side PostHog Tracking & External Provider Seams
- **Modules:** `providers/posthog_provider.ts`, `app/middleware/posthog_context_middleware.ts`, `app/exceptions/handler.ts`, `config/otel.ts`, `app/services/posthog_support_service.ts`, `tests/helpers/fake_posthog.ts`, `tests/helpers/posthog_support.ts`.
- **Diagnosis:**
  - `app.container.make('posthog')` + null check + `{ app: 'fanzines', surface: 'server' }` is duplicated **10 times across 8 files**, with inconsistent error containment (only `BillingEntitlementSyncService` wraps `capture` in `try/catch`).
  - PostHog request-identity resolution is duplicated in 3 files.
  - Binding raw `PostHog | null` forces `fake_posthog.ts` to cast `as unknown as PostHog`. `PosthogSupportService` is cleanly `@inject()`ed by `SupportMessagesController`, yet zero tests swap it—patching `globalThis.fetch` and mutating `posthogConfig` instead.
- **Dependencies:** **True external**.
- **Deepening move:** Bind an app-owned `Analytics` port in `PostHogProvider` (real, no-op, and `FakeAnalytics` adapters) owning the envelope, error containment, and `resolvePosthogIdentity(ctx)`. Add `FakePosthogSupportService` for functional/browser controller tests.

### Priority 7 — Targeted Backend & Frontend Interface Tightenings
- **`app/fanzine/zine_image.ts`:** Move security headers (`nosniff`, `CORP`, `CSP: sandbox`) and versioned cache policy into `ZineImage.serve(...)` (currently repeated in 6 controllers); add `ZineAsset.findReferenced(source, sha256)`; fix `contentType()` to reuse `ASSET_EXT_TO_MIME`; replace dynamic `env.get('DRIVE_DISK') === 'r2'` branching with a real disk/delivery seam.
- **`app/fanzine/image_payload.ts`:** Add preset factories (`fromUploadedAsset`, `fromUploadedCover`, `fromUploadedOgImage`) that strip metadata by default; narrow `dimensions()` return type to non-null `{ width, height }`.
- **`app/services/billing_entitlement_sync_service.ts` + `receive_polar_webhook_controller.ts`:** Collapse the 2-step `verifyWebhook` → `applyPolarWebhookEvent` pipeline into one `handleWebhook(rawBody, headers)` entry point.
- **`app/models/user_entitlement.ts` + `PolarGatewayService` + `config/billing.ts`:** Add `resolveForUser`, `hasActiveLifetime`, `hasActiveAnnual`, `canManageBilling` on `UserEntitlement`; hide `billingConfig.products[plan]` and BCP 47 `.language` formatting behind `PolarGatewayService`; move `trustCloudflareHeaders` out of `config/billing.ts` so `config/app.ts` stops importing `#config/billing`.
- **Dead model surface (fails deletion test):** Delete 5 zero-caller symbols—`Zine.touchUpdatedAt`, `Zine.isPublished`, `ZineAsset.forUser`, `ZinePublication.active`, `ZinePublication.forUser`. Re-export `MAX_ZINE_TITLE_LENGTH` and `MAX_ZINE_DOCUMENT_ELEMENT_COUNT` in `app/values/zine_limits.ts`.
- **Frontend drag/drop & modals:** Unify file/layout/shape drag state across `use_zine_drag_state.ts`, `use_page_tile_drop.ts`, `use_page_layouts.ts`, `use_zine_editor_view.ts`, and `zine_editor.vue`; collapse the 10-ref `hasBlockingDialog` union in `zine_editor.vue`.

---

## 3. Design It Twice: Frontend Document Session & Persistence (Priorities 1 & 2)

### 3.1 Problem Space & Non-Negotiable Constraints

Any deepened interface for Priorities 1 & 2 must satisfy six coupled invariants:
1. **Two undo layers:** 30-step canvas undo/redo ignores selection, title, and export flags, coalesces `<input type="range">` drags, absorbs web-font height refits without extra steps, and never crosses a whole-document replacement. Whole-document replacement (`file`, `template`, `discard`) shares one unified replace-undo slot.
2. **Automatic Blob URL lifetime:** Never revoke a `blob:` URL while referenced by live elements, canvas history, replace-undo, pending import preview, in-flight local IDB write, in-flight cloud upload/save, or an external PDF/social export snapshot. Cloud save URL rewrites (`blob:` → `/zines/:id/assets/:sha256`) update live state and history snapshots in place with zero bogus undo steps.
3. **Uncommitted inline text edit:** Live text edits in `page_canvas.vue` fold into local draft writes, flip cloud status from `'saved'` to `'dirty'`, and flush automatically before save, publish, export, page switch, or replacement.
4. **Multi-tab local safety & cloud promotion:** Failed IDB read latches `'unavailable'` (never overwrites). Multi-tab writes enforce optimistic `revision` (`LocalDraftConflict`) and per-account `owner`. On initial cloud create, local draft stays active until follow-up saves (including pending text) settle, then retires only this tab's revision.
5. **Cloud sync, publishing & handoffs:** 2.5s debounced autosave, serialized saves detached via `cloudContextVersion` on document replacement, `uploadSession` asset dedup, cover-only re-render when front-cover changes, `409` conflict, quota errors (`images | drafts`, `canUpgrade`), publication CRUD (`publish`/`unpublish`), `history.replaceState` on create, and guest/remix handoffs (legacy key recovery; never overwriting a signed-in user's local draft on failed handoff save).
6. **Navigation guard & instance scope:** Pre-Inertia `popstate` tracking + Inertia/beforeunload unsaved-changes guard; zero module-global singletons or callback registries; single idempotent teardown.

### 3.2 Four Candidate Designs Explored

| Dimension | Design A: Minimal Interface | Design B: Maximum Flexibility | Design C: Common-Caller Ergonomics | Design D: Ports & Adapters Core |
| --- | --- | --- | --- | --- |
| **Core shape** | 3 exports (`createZineRuntime`, `useZineRuntime`, `useZineSession`); 3-member session (`state`, `dispatch`, `dispose`) | `createZineSession` with composable `ZineCommand` + `transact(recipe, { lane, coalesceKey, amendLatest })` + `LiveEditOverlay` + `ZineSessionExtension` | Flat `@vue/reactivity` `ZineSession` (`provideZineSession` / `useZineSession`) with unwrapped props & `v-model="zine.title"` | Pure-TS `ZineSession` with grouped namespaces (`doc`, `history`, `files`, `sync`), `withRetainedSnapshot`, `onEvent`, + thin Vue bridge |
| **Entry points** | `createZineRuntime`, `useZineRuntime`, `useZineSession` | `createZineSession`, `provideZineSession`, `useZineSession`, `createHandoffChannel` | `createZineSession`, `provideZineSession`, `useZineSession`, `createZineSessionHost`, `stageRemixHandoff` | `createZineSession`, `stageRemixHandoff` + external `provideZineSession` / `useZineSession` bridge |
| **Pending text** | `{ type: 'textEdit', phase: 'stage' \| 'commit' \| 'cancel' }` | Generic `LiveEditOverlay` (`applyToSnapshot` + `commit`) | `beginTextEdit` / `setPendingText` / `commitTextEdit` | `doc.textEdit.{begin, update, syncWithoutClosing, commit, cancel}` |
| **Blob lease for export** | `dispatch({ type: 'export', format: 'snapshot' })` → `{ snapshot, release }` | `assets.acquireSnapshotLease(purpose)` → `{ snapshot, release }` | `withSnapshot(fn)` (scoped RAII callback) | `withRetainedSnapshot(fn)` (scoped RAII callback) |
| **Seam count** | 6 adapters bundled under `ZineAdapters` | 6 adapters + `ZineSessionExtension` | 6 optional adapters (wired by `provideZineSession`) | 6 explicit ports (`Cloud`, `Storage`, `Media`, `Runtime`, `Analytics`, `Router`) |
| **Biggest strength** | Cleanest app-root `ZineRuntime` (solves pre-Inertia `popstate`, logout, remix handoff without globals) | Explicit transaction lanes (`canvas`, `ephemeral`, `document-meta`, `replace`, `amendLatest`) eliminate watcher causality bugs | Effortless Vue template usage (`zine.title`, `zine.save()`, zero `.value`) | Pure TS core (no Vue `Proxy` / IDB `DataCloneError` hazards), scannable namespaces, `onEvent` centralizes toasts/analytics |
| **Biggest weakness** | Verbose `dispatch({ type: 'history', action: 'undo' })`; mixed sync/Promise conditional return type; deep proxy overhead | Heavy caller concept count (`TransactionWriter`, `LiveEditOverlay`, `GestureHandle`, extensions); `tx.mutate()` escape hatch | ~80-member flat kitchen-sink object; `@vue/reactivity` proxies leak into persistence core; duplicated toast logic across Vue callers | 6 ports × 2 adapters = 12 adapter files if ungrouped; `shallowRef` structural sharing discipline needed on high-frequency edits |

### 3.3 Comparison: Depth, Locality & Seam Placement

- **Depth (leverage per unit of interface):** Design A minimizes *export count*, not *interface size*—callers still have to learn the 10-family `ZineCommand` union and remember which variants return a `Promise`. Design C maximizes *immediate Vue convenience*, but its 80-member flat surface blurs unrelated concerns (shape fills next to cloud conflicts). **Design D's 4 grouped namespaces (`doc`, `history`, `files`, `sync`) + scoped `withRetainedSnapshot(fn)`** hit the highest practical depth: callers learn 4 predictable nouns with full IDE dot-completion and cannot leak a blob lease.
- **Locality (where change concentrates):** All four designs achieve the big win—collapsing 16 modules, 5 undo systems, 4 global registries, and 5 cross-watchers into one module. **Design B's internal transaction-lane model** (`canvas | ephemeral | document-meta | replace | system-rewrite`) is the cleanest way to *implement* that locality so that overlay flushing, history boundaries, blob retention, and cloud detachment are enforced in one choke point rather than re-coded per method.
- **Seam placement:** Putting `@vue/reactivity` *inside* the core (Design C) blurs the framework seam and introduces Vue `Proxy` traps in IndexedDB `put` and Konva renders. Keeping the core pure TypeScript behind a thin Vue reactive bridge (Design D) and owning app-root browser lifecycle inside a single `ZineRuntime` (Design A) places every seam strictly on a real `DEEPENING.md` dependency boundary.

### 3.4 Recommended Target Design (Hybrid: D + A + B internals)

Adopt **Design D's pure-TypeScript core & grouped namespaces**, **Design A's `ZineRuntime` app-root entry point**, **Design B's internal transaction-lane kernel** (hidden behind typed methods), and a **tighter 4-port seam** (5 if `AnalyticsPort` stays separate to reuse `zine_analytics_client.ts`).

#### Target Entry Points & Interface Sketch

```ts
// inertia/session/index.ts (pure TypeScript — zero Vue, zero DOM globals)

export function createZineRuntime(ports: ZineRuntimePorts): ZineRuntime

export interface ZineRuntime {
  openSession(config: ZineSessionConfig): ZineSession
  stageRemixHandoff(snapshot: ZineSnapshot, options: { isOwner: boolean; locale: string }): Promise<void>
  hasLocalDraft(userId?: number): Promise<boolean>
  syncAccount(userId: number | null): Promise<void>
  readonly hasActiveContent: boolean
  subscribeContent(listener: (hasContent: boolean) => void): () => void
  dispose(): void
}

export interface ZineSession {
  readonly snapshot: ZineSessionSnapshot
  subscribe(listener: (snapshot: ZineSessionSnapshot) => void): () => void
  onEvent(listener: (event: ZineSessionEvent) => void): () => void

  mount(options?: ZineSessionMountOptions): Promise<ZineSessionMountResult>
  dispose(): void

  /** Flushes pending text, retains snapshot blob: URLs for the duration of `fn`, releases in finally. */
  withRetainedSnapshot<T>(fn: (snapshot: ZineSnapshot) => Promise<T> | T): Promise<T>

  readonly doc: {
    selectPage(pageId: PageId): void
    selectElement(id: string | null): void
    addText(initialText: string): string
    addShape(kind: ShapeKind): string
    importImages(files: File[], options?: { startPageId?: PageId }): Promise<ImageBatchInsertResult>
    updateElement(id: string, patch: Partial<ZineElement>): void
    adjustTextHeight(id: string, height: number): void // amends latest history tip (no bogus undo step)
    deleteElement(id: string): void
    transformSelected(action: SelectedElementAction): void
    setShapeFill(id: string, command: ShapeFillCommand): Promise<ShapeImageFillResult | void>
    setPageStyle(target: PageId | 'all', patch: Partial<PageStyle>): void
    applyLayout(layoutId: PageLayoutId, pageId: PageId): LayoutStampView | null
    removeLayoutStamp(key: number): boolean
    setMeta(patch: { title?: string; previewGuides?: boolean; exportGuides?: boolean; exportSafeMargins?: boolean }): void
    readonly textEdit: {
      begin(elementId: string): boolean
      update(text: string): void
      syncWithoutClosing(): void
      commit(): void
      cancel(): void
    }
  }

  readonly history: {
    undo(): void
    redo(): void
    beginGesture(): void
    endGesture(): void
    restoreReplaced(token?: string): boolean
    dismissReplaced(token?: string): void
  }

  readonly files: {
    openFanzine(file: File, inputMethod: FanzineImportInputMethod): Promise<boolean>
    resolvePendingImport(decision: 'confirm' | 'cancel'): Promise<boolean>
    exportFanzine(options?: { beforeDiscard?: boolean }): Promise<boolean>
    requestTemplate(id: StarterTemplateId, inputMethod?: TemplateInputMethod): boolean
    resolvePendingTemplate(decision: 'confirm' | 'cancel'): void
    startNewDraft(): boolean
  }

  readonly sync: {
    saveToCloud(options?: { silent?: boolean; forceNew?: boolean }): Promise<boolean>
    retryCloudSave(): Promise<boolean>
    retryLocalSave(): void
    reloadLatestCloudVersion(): void
    publish(input: PublishZineInput): Promise<PublishZineResult>
    unpublish(): Promise<UnpublishZineResult>
    prepareGuestHandoff(intent: 'save' | 'publish'): Promise<boolean>
  }
}

// Thin Vue bridge outside the core seam (inertia/composables/use_zine_session.ts)
export function installZineRuntime(app: App): ZineRuntime
export function useZineRuntime(): ZineRuntime
export function provideZineSession(options: VueZineSessionOptions): VueZineSession
export function useZineSession(): VueZineSession
```

#### Target Ports (Every Seam Has 2+ Real Adapters)

| Port | Category (`DEEPENING.md`) | Production Adapter | Test Adapter (Node Japa) |
| --- | --- | --- | --- |
| `CloudZinePort` | **Remote but owned** | `HttpCloudZineAdapter` (`fetch`, XSRF, `FormData`, 409/quota decoding) | `InMemoryCloudZineAdapter` (versions, conflicts, quotas, upload dedup, pause/resume gates) |
| `DraftStoragePort` | **Local-substitutable** | `BrowserDraftStorageAdapter` (IDB `fanzines-local` + `fanzines-cloud-handoff` + `localStorage`/`sessionStorage`) | `InMemoryDraftStorageAdapter` (optimistic revision CAS, `unavailable` injection, TTL, legacy keys, account swap) |
| `MediaPort` | **Local-substitutable** | `BrowserMediaAdapter` (DOM `URL`, Canvas decode/downsample, signed R2 cache, cover/OG render, `fitTextHeight`, fonts, download) | `FakeMediaAdapter` (tracks live vs revoked `blob:` URLs, render counts, deterministic metrics) |
| `HostNavigationPort` | **Local-substitutable + True external** | `BrowserInertiaHostAdapter` (pre-Inertia `popstate`, `replaceState`, timers/clock, `visibilitychange`, `beforeunload`, `confirm`, Inertia router visits) | `FakeHostAdapter` (virtual clock `advanceTime(ms)`, scripted confirms, simulated Back/Forward & visits) |
| `AnalyticsPort` | **True external** | `PostHogAnalyticsAdapter` (wraps `zine_analytics_client.ts`) | `RecordingAnalyticsAdapter` (optional spy; defaults to no-op) |

#### Private Internal Architecture (Hidden Behind `ZineSession`)

Keep the implementation clean with private internal files under `inertia/session/internal/`—never imported by callers or tests:
- `transaction_kernel.ts` — single choke point applying `canvas | ephemeral | document-meta | replace | system-rewrite` lanes, automatic `textEdit.commit()` flushing, and structural sharing for `ZineSessionSnapshot`.
- `blob_ledger.ts` — ref-counted `blob:` lifetime tracker across live state, history, `replaceUndo`, pending import preview, in-flight I/O, and `withRetainedSnapshot`.
- `history_engine.ts` — 30-step canvas undo/redo, gesture coalescing, `amendLatest` text refit, in-place URL rewrite, and single-slot `replaceUndo`.
- `local_draft_sync.ts` — recovery, `'unavailable'` latch, serialized optimistic-revision writes, and settled cloud promotion.
- `cloud_sync.ts` — debounced autosave, serialized save queue, `cloudContextVersion` detachment, `uploadSession` dedup, cover-only re-render, 409/quota state, publication CRUD, and handoff consumption.

#### Suggested Incremental Migration Order

1. **Extract pure geometry & `ZineSnapshot` type** (`use_zine_element_actions.ts` → `inertia/utils/zine_layout.ts`, `ZineSnapshot` → `inertia/types/zine.ts`) and add Node Japa unit tests.
2. **Build `CloudZinePort` + `HttpCloudZineAdapter` + `InMemoryCloudZineAdapter`** and route `share_zine_modal.vue` publish/unpublish + `use_cloud_zine.ts` through it (deleting raw `fetch` & `buildJsonHeaders` export immediately).
3. **Build `DraftStoragePort`, `MediaPort`, `HostNavigationPort` + pure-TS `ZineRuntime` / `ZineSession`** with comprehensive Node Japa tests covering all 6 invariants (replace-don't-layer).
4. **Wire thin Vue bridge (`provideZineSession` / `useZineSession`)** into `inertia/app.ts`, `layouts/fanzines.vue`, `pages/zines/show.vue`, `zine_editor.vue`, `page_canvas.vue`, `share_zine_modal.vue`, and child editor components, deleting the 16 legacy modules and 4 global registries.
5. **Run full Playwright browser suite (`tests/browser/cloud_zines.spec.ts`, etc.)** to verify browser-specific IDB, R2 signed-URL fallback, and Safari `popstate` behavior against the real production adapters.
