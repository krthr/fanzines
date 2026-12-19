# Fanzine saving and offline editing

**Design proposal · 18 December 2026 · Baseline `80e69eb`**

**Keep one shared browser draft and save private cloud projects to the server.** Creators can download an editable `.fanzine` file from either editor. Signing in, signing out or losing connectivity never moves a document.

This proposal consolidates the earlier saving designs. It describes the intended behavior. The [implementation plan](#delivery-and-verification) lists tasks and acceptance criteria for each of the three phases.

[State diagrams](#authentication-and-fanzine-states) · [Local recovery](#the-shared-browser-draft) · [First cloud save](#saving-a-local-project-to-the-cloud) · [Offline access](#offline-editing-and-authentication) · [Cloud saves](#cloud-save-rules) · [Backups](#backups-and-leaving) · [Acceptance checks](#acceptance-checks)

## What survives closing the tab?

| Working on                                | While editing                                                                             | After closing                                                                                    |
| ----------------------------------------- | ----------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| Local draft at `/editor`                  | Guests and signed-in creators share one IndexedDB workspace per browser profile and site. | **Continue draft** restores the last successful local write while the browser retains site data. |
| Existing cloud draft at `/zines/:id/edit` | The owner edits in memory. Autosave updates the private server draft.                     | The last confirmed server version can be reopened online. Unsent changes can be lost.            |
| Downloaded `.fanzine`                     | The file captures one editable snapshot. Opening it starts independent local work.        | The creator can reopen a file they kept. Later edits do not change that file.                    |

A creator leaves local zine A on the device, opens cloud zine B and loses connectivity. B remains editable in its tab. The creator can download a copy or keep the tab open for a reconnect attempt. Returning to `/editor` still opens A. Readers of B see the last explicitly published version.

**A reload, crash or mobile tab eviction can lose unsent cloud edits.** Cloud editing has no IndexedDB recovery, offline library, persistent retry queue or background sync. Overwriting A on cloud open risks losing the only copy. A second fixed slot would make unrelated cloud tabs compete and leave private content on shared devices.

## Authentication and fanzine states

Read the two diagrams together. Each tab has an **account state** and an **open fanzine state**. For example, if the creator edits B offline, the account is **Unverified** and B is **Waiting offline**. Local draft A stays in IndexedDB.

### Account state

A cached page starts unverified. Only a [server check](#checking-the-account) can confirm the current user or the absence of a session. The shared draft is available in all three states.

```mermaid
stateDiagram-v2
    accTitle: Authentication in this tab
    accDescr: The server confirms a user or no session. A lost connection leaves either state unverified.
    direction LR
    state "Unverified" as Unknown
    state "Signed out" as Guest
    state "Signed in" as Account

    [*] --> Unknown
    Unknown --> Guest : No session
    Unknown --> Account : Valid session
    Guest --> Account : Sign in
    Account --> Guest : Logout or expiry
    Guest --> Unknown : Offline
    Account --> Unknown : Offline
    Account --> Account : Switch user
```

### Open fanzine state

Follow one project at a time. **New**, **Continue** and **Import** enter the local editor. Opening an existing cloud project requires its owner online. Downloading a `.fanzine` leaves the current state unchanged.

```mermaid
stateDiagram-v2
    accTitle: Local and cloud fanzine states
    accDescr: A local project stays local until a confirmed first save. Existing cloud edits can wait offline, require action or lock when the account changes.
    state "Local editor" as Local {
        direction LR
        state "Browser draft" as Stored
        state "This tab only" as Temporary
        Stored --> Temporary : Write failed
        Temporary --> Stored : Write confirmed
    }
    state "First cloud save" as Creating
    state "Saved to cloud" as Saved
    state "Unsaved edits" as Pending
    state "Waiting offline" as Waiting
    state "Action needed" as Blocked

    [*] --> Local : New, Continue or import
    Local --> Creating : Save or Share
    Creating --> Local : No ID or target detached
    Creating --> Saved : Latest edits saved
    [*] --> Saved : Owner opens online

    Saved --> Pending : Edit
    Pending --> Saving : Owner online
    Saving --> Saved : Latest edits saved
    Pending --> Waiting : Offline
    Saving --> Waiting : Disconnected
    Waiting --> Saving : Same owner verified
    Waiting --> Blocked : Sign-in needed
    Saving --> Blocked : Save failed
    Blocked --> Pending : Resolved

    Pending --> Locked : Logout or switch
    Locked --> Pending : Owner returns
```

Three account events affect an open fanzine differently.

- **Sign-in** enables cloud actions. A [first save](#creating-and-finishing-the-first-save) requires an explicit Save or Share request. If the response is lost, keep the local work and check My fanzines before creating another copy.
- **Reconnect** allows one automatic retry of an eligible [cloud update](#cloud-save-rules) after verifying the same owner. Session expiry in a live editor pauses saving and permits backup. A restored tab must first [check for a missed logout](#checking-the-account). A clean project needs no write.
- **Confirmed logout or account switch** closes a clean private project and locks any unsaved private work, including pending, offline, saving and failed edits. Only the original owner can unlock it. The shared draft remains available unless explicitly removed.

## Entering the editor

| Entry                                                                                   | Behavior                                                                                                                                                                                                                                                                                                                                     |
| --------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Home or direct `/editor`                                                                | Check the shared slot regardless of login. Offer **Continue draft** first when populated and **Create new** otherwise. Keep New available as a secondary action. Check again on entry and focus.                                                                                                                                             |
| New from Home, My fanzines or an existing cloud editor                                  | Start locally, even when signed in. Protect the current editor, then offer to keep, download or explicitly replace an existing local draft. A blank canvas consumes no cloud quota.                                                                                                                                                          |
| My fanzines or a private edit link                                                      | Require the owner online. Load the requested document, version, publication and asset references. Skip local recovery and local writes. An ordinary login for this link never uploads the browser draft.                                                                                                                                     |
| Open file, drop, keyboard shortcut or [PWA file launch](../public/manifest.webmanifest) | Validate the archive first. Open it as a new local project, even when launched from B. Protect B and A separately before switching. A later cloud save creates a new private zine.                                                                                                                                                           |
| Starter template or Reader Remix                                                        | Opening `/editor?template=…` or starting a remix creates a local project after checking A. A remix needs permission and independent image bytes. Applying a [template](../inertia/composables/use_zine_templates.ts) inside cloud draft B changes B in place. Always confirm the destination by name, even if B is blank. Leave A untouched. |

If [My fanzines](../inertia/pages/zines/index.vue) is already open when connectivity drops, **New** can still open the cached editor with `?draft=new`. If the editor is unavailable, explain that it needs a connection and keep the current page. Reconnecting never uploads the new draft automatically.

**New from B** preserves the route back to B. After the leave and replacement checks, call [`refreshCloudOnBack()`](../inertia/composables/use_cloud_navigation.ts) and use `router.push` to open a local editor entry. Back must fetch B’s latest authorized server version. If the visit fails or the creator cancels, keep the current editor and history position. File import uses replacement instead, as described below.

### Opening a file while editing a cloud zine

The [file importer](../inertia/composables/use_fanzine_file.ts) currently loads into the active canvas, which can still target B for autosave. Use one sequence for every file entry point, including an OS launch into an existing tab.

1. Parse and validate the incoming archive and prepare its images off the canvas. Keep B mounted. If B has pending work, offer **Stay**, **Download B** or explicit permission to leave without saving. A download keeps B open.
2. Check A separately. If present, offer to cancel, download A or confirm replacement. Build A’s backup from its stored snapshot and images without loading them into B. If A cannot be read, refuse replacement. Recheck B’s identity and edits, then prevent further input during the final switch.
3. Commit the import to the local slot in one transaction against A’s observed revision. Cancellation, invalid data, a stale revision or a failed write preserves the previous project. If storage is unavailable or full, offer **Open in this tab only** after the same leave check. This choice bypasses local writes and leaves the stored draft untouched.
4. Only after success, detach B’s save target, publication, upload state and undo history. Use Inertia’s `router.replace` to replace the current entry with localized `/editor` and remove B’s page props. No network request is needed. The local editor reads the committed revision or consumes the temporary import once from memory. Never put file bytes in page history. Back must not restore stale cloud props.

## The shared browser draft

Use the existing [IndexedDB transaction](../inertia/utils/draft_transaction.ts), [image and revision handling](../inertia/utils/local_draft_idb.ts) and [local write queue](../inertia/composables/use_local_draft.ts). Today these select `guest` or `user:<id>`. Use one active slot in `fanzines-local` for everyone. Give the [local editor](../inertia/pages/editor.vue) a stable key independent of the account. Refreshing account controls must leave the canvas, focus, history and write queue intact.

- **Save what is visible.** Include title, pages, styling, layout, export settings, text still being typed, photos and shape fills. Keep stable image keys and original bytes with MIME types. Recreate object URLs on restore. Write the snapshot, changed image collection and revision atomically. Text edits should reuse unchanged image data.
- **Serialize and check revisions.** Coalesce rapid edits. Mark saved only after the latest transaction completes. Check the expected revision on write, replacement, discard and promotion. Advance the revision even on clear. A stale tab keeps its edits in memory and offers download or reload. It cannot overwrite a newer revision or recreate a discarded draft.
- **Distinguish empty from unknown.** A blocked read, missing image or corrupt record never authorizes an overwrite. Offer retry or temporary in-tab editing. If the record is corrupt but its revision can be checked, allow a separately confirmed **Clear unreadable browser draft** for that revision only. Never clear the whole database.
- **Handle failed writes.** Keep the previous revision, show **Changes only in this tab**, offer a backup and guard departure. Keep local and cloud retries separate. Temporary projects can open validated files in memory. Persist them only after a successful read and the usual replacement check.

### Privacy and sign-out

Show the privacy notice at the first meaningful local edit, including a file, template or remix. Scope acknowledgement to this draft in this tab. Reset it on replacement or sign-out. Remind the creator on the first in-app departure if unacknowledged. Only show the saved label after the write succeeds.

> **Saved on this device**  
> Anyone using this browser profile can reopen this draft, even after you sign out. Clearing site data can erase it. Download a .fanzine copy to keep it.

1. Protect any pending work in the departing tab. Explain that signing out leaves the shared draft on this device. Complete [server logout](../app/controllers/sessions_controller.ts) before offering file or removal actions. If logout fails, say so. Storage failure must never block logout.
2. After confirmed logout, use the persistent layout across the redirect to Home. For the shared draft only, offer **Keep on this device**, **Download .fanzine** or **Remove from this device**. Dismissal keeps the draft. Download from the stored snapshot and keep the choice open.
3. Confirm removal separately and check the revision at deletion. Report failure honestly. Broadcast a successful clear. Matching clean tabs clear the canvas and status. Tabs with unsaved edits stop writing and offer recovery. Recheck on focus or history restoration so a stale tab cannot recreate removed work.

### Migration without losing existing work

1. Reuse the guest snapshot, images and revision under their current keys. This avoids copying large image collections at startup.
2. Keep legacy `user:<id>` records outside the shared slot and logout prompt. After fresh server verification, alert their owner on Home and in the editor even when the shared slot is empty. Offer export or explicit restoration with the privacy notice and replacement check. Preserve the original until the owner removes it.
3. Preserve outstanding [handoffs](../inertia/utils/cloud_handoff_idb.ts) and [Reader Remix](../inertia/pages/zines/show.vue) data during rollout. Accept valid, matching handoffs. Offer ambiguous legacy data for deliberate recovery without automatic upload. Do not delete the database on boot. Keep compatibility readers while older tabs and the remix flow still depend on them.

## Saving a local project to the cloud

From the local editor, only **Save to cloud** or **Share** starts a private cloud project. Sign-in, an upgrade, returning online or visiting a bookmark cannot create one by themselves. A local project stays local until the server confirms the latest work.

### Returning from Google sign-in

A blank canvas has no draft revision. **Sign in to save** on a blank canvas clears any old editor intent and returns to the localized editor without saving, uploading or consuming cloud quota. For a nonempty project, complete the handoff in this order.

1. Commit pending text. Before redirecting, finish the local write including images. If it fails, keep the editor open for retry or download. A creator already signed in may still explicitly save from memory if local storage failed.
2. Keep only the action, expected revision, request time and a one-use attempt ID in `sessionStorage`. Reuse the shared draft instead of writing a second archive for sign-in. Bind the ID and locale to the [server OAuth attempt](../app/controllers/social_auth_controller.ts). On success, return to the localized editor with a one-request `editorSignIn` flash containing the attempt ID and authenticated user ID. A tab marker can be [copied to another tab](https://developer.mozilla.org/en-US/docs/Web/API/Window/sessionStorage). Require both records and a matching current account and revision.
3. Render the recovered canvas before uploading. Consume the matched intent once, before sending. If the tab cannot store the intent, the callback is missing after reload, the revision changed, the device is offline or the attempt expired after two hours, require a fresh action. The local project remains recoverable without the flash.
4. Cancel the intent on denial, abandonment, unrelated login, New, import, template or remix. Clear only the abandoned editor redirect, preserving unrelated intended destinations. If another tab already signed in before the redirect or callback, return to the localized editor without submitting. Keep the draft and show the actual destination account.

### Creating and finishing the first save

- **Create once.** Capture an immutable snapshot, upload missing assets and send `POST /zines`. An upload session reserves images. It cannot deduplicate document creation. If the result is uncertain, show **Check My fanzines before creating another copy**. Preserve local work. Never automatically repeat a create, including after reload.
- **Catch up in the same tab.** Keep `/editor`, shared local writes and local privacy rules until the switch completes. Keep the returned ID, owner and version in memory as the pending destination. If edits arrived during creation, including active text, update that ID after commit. If this fails, say **Cloud draft created. Your latest changes are still local.** Use “only in this tab” if local saving failed. Retry targets that same ID.
- **Protect an interrupted transition.** Guard navigation and defer locale changes while saving. A confirmed replacement, logout or account change cancels pending actions and detaches the target. Ignore late responses. Never copy private server contents back into the shared slot. After reload, recover only the local document. Before saving any recovered local draft to the cloud, explain that this creates a new project and offer a link to check My fanzines first. This general warning needs no stored first-save marker.
- **Finish.** Once the server confirms the latest snapshot, briefly pause input, drain local writes and recheck the project, owner and pending text. If newer edits exist, resume local writes and catch up first. Clear only the matching source revision. Never clear a slot for a temporary project. Preserve a revision another tab wrote and disclose any local copy left behind. Switch to the localized cloud URL and use only cloud saves thereafter.
- **Share separately.** After a successful switch, open [sharing](../inertia/components/zine/share_zine_modal.vue) only for the same project and owner. If the creator is typing, offer **Continue sharing** without stealing focus. Only a separate confirmation publishes or updates the reader.

## Offline editing and authentication

Connectivity controls which actions can run. The server determines who is signed in. A failed connection leaves the current account unverified. It must never simulate logout, clear the user prop, remount the editor, reset analytics identity or detach the cloud ID.

### Starting offline

Serve a cached, anonymous local editor. Allow local creation, Continue, import and available exports. Explain that sign-in, server logout, My fanzines, private opens, cloud writes and publication need connectivity. A first visit without cached editor assets requires a connection. A private edit URL must never silently open the shared draft instead.

### Preparing the offline cache

Today [registration](../inertia/composables/use_pwa.ts) warms the current path. The [service worker](../public/sw.js) caches eligible HTML and Inertia responses by pathname and clears dynamic caches on authentication requests. A visit to the library alone can leave the offline editor unavailable.

1. **Build one asset list.** Have the [Vite client build](../vite.config.ts) emit a content-hashed JSON file under `/assets/`, where [static responses are immutable](../config/static.ts). Expose its URL and build ID through the [page layout](../resources/views/inertia_layout.edge). Include the Home and editor entry points, lazy chunks, styles, fonts, file handling, rendering and supported exports. Explicitly include [`TEMPLATE_PLACEHOLDER_IMAGE_SRCS`](../inertia/utils/page_layouts.ts) and [`HOUSE_ZINE_PDF_IMAGE_SRCS`](../inertia/utils/house_zine_pdf.ts). These public image paths are absent from Vite’s import graph and currently warm only after the [editor mounts](../inertia/components/zine/zine_editor.vue).
2. **Use one build ID.** Pass the list URL and ID to the worker during warm-up. Use that ID for the offline cache and the production [`CACHE_VERSION` stamp](../adonisrc.ts). [Japa](../bin/test.ts) serves the source worker without that stamp. Its PWA setup must generate the same client artifacts and use the ID from the page. Reject a warm-up if the HTML, asset list and any production stamp disagree.
3. **Keep the last working version.** From any entry point, fetch localized Home and editor HTML without credentials. Prepare a separate cache for the new build and locale. Mark it ready and record the active locale only after both anonymous pages and all required assets succeed. Keep the previous complete cache through login, logout, worker activation and failed upgrades. Prune it only after the replacement is ready. Remove old personalized caches immediately on upgrade.

### Opening a cached page

- **Limit fallback to Home and the local editor.** On a network failure during a safe Inertia GET, offer the same destination through a guarded full navigation. Other routes, including login and privacy, use the generic offline page. Keep personalized HTML, Inertia JSON, session data and OAuth responses out of Cache Storage. Never substitute a cached page for an HTTP error, a write or a server-dependent query.
- **Resolve the locale before startup.** The [manifest](../public/manifest.webmanifest) launches unprefixed `/editor` with `source=pwa`, `source=pwa-shortcut` or `source=pwa-file`. Offline, use the most recently completed locale for those three launches. For direct links, honor the URL locale, including [Spanish by default](../app/values/locales.ts). If the requested page is unavailable in that locale, show the offline fallback. The [server embeds translations for one locale](../app/middleware/inertia_middleware.ts) in each page.
- **Preserve the launch action.** Before Inertia starts, use the selected page’s localized URL and the incoming allowed `draft`, `template` and `source` values. Keep the address bar and page URL in sync. Deliver a queued file once to the ready editor.
- **Start unverified.** Mark fallback HTML so [app startup](../inertia/app.ts) can identify it even when the browser reports online. Suppress account broadcasts and analytics identification or reset, including in `beforeUpdate`, until identity is verified. A cached page without a user never implies logout.

### Refreshing account controls

After an anonymous launch, check the session on reconnect, focus or Retry. If the server confirms no session and the page already has guest props, skip the reload. Otherwise request an Inertia partial reload for only `user` and `userPermissions` on the same page, preserving state and scroll. Ignore stale results. Enable account controls and synchronize analytics only when the latest verified identity and props agree.

Tag this background request. Only that same-page account refresh bypasses the [editor’s visit handlers](../inertia/composables/use_cloud_navigation.ts) and [layout navigation errors](../inertia/layouts/fanzines.vue). It must never ask to leave, toggle `isLeaving`, make the [editor](../inertia/components/zine/zine_editor.vue) inert, or report a failed navigation. A failed refresh leaves the account unverified and typing uninterrupted. Real departures still use the normal guards.

### Losing connectivity in an open cloud editor

Keep the canvas editable. Show this message only for an existing cloud update eligible to resume automatically. More specific recovery actions take priority.

> **Offline · Waiting to reconnect**  
> Keep this tab open. Your latest changes are only in this tab. We'll try to save when you reconnect.  
> **Download .fanzine**

Use the existing [save status](../inertia/components/zine/cloud_save_status.vue) live region and a stable download button in Design and Review, including mobile. Avoid a toast per edit. Keep focus in active text fields. Localize notices, controls, Home, help and privacy disclosures in English, Spanish, French and Brazilian Portuguese.

| Event                                                         | Decision                                                                                                                                                                                                                                                                    |
| ------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Offline, no changes                                           | Keep the last confirmed status. Show the general offline notice. No exit prompt or reconnect write.                                                                                                                                                                         |
| Offline, pending update                                       | Pause requests. Derive waiting from connectivity and unsaved work, including visible text that has yet to commit.                                                                                                                                                           |
| Browser reports online but the server is unreachable          | Keep edits open. Show **Retry cloud save** and backup. Avoid polling or an automatic retry loop.                                                                                                                                                                            |
| Session expired or request token rejected                     | Pause saving. Check the session and refresh request protection. Allow same-account sign-in without navigating the editor away. Recheck on return or Retry.                                                                                                                  |
| Explicit logout or a different account                        | Stop cloud work, invalidate private history and hide private content. Clear clean editors. Lock unsaved work in the existing tab until the original owner reauthenticates or the changes are explicitly discarded. Never let a different account view, export or upload it. |
| Version conflict, quota, throttling or other server rejection | Keep the specific resolution visible. Offer reload with explicit discard or Save as copy on conflict, storage management for quota, or appropriate manual retry. Reconnection cannot clear these errors.                                                                    |

### Checking the account

**Read before resuming.** Add a same-origin `GET /session` returning the current user ID or null with `Cache-Control: private, no-store`. Use it after an interruption or reauthentication. A failed check means unknown. A null result pauses private saves for sign-in. It cannot distinguish session expiry from a logout in another tab. Only the original owner may resume private saves. Keep [session duration](../config/session.ts) unchanged.

**Check each write too.** The session can change between that read and the first [image upload](../app/controllers/zine_assets_controller.ts). The editor sends `X-Expected-User-Id` captured at open or explicit save on asset uploads, zine creation, copies, updates and publication POST/DELETE. On the [server routes](../start/routes.ts), compare it with the authenticated user before throttling or storage side effects. Keep resource authorization and version checks. Reject mismatches with `412 E_ACCOUNT_CHANGED` and lock private work. Return the expected mismatch directly or exclude this specific code from [exception reporting](../app/exceptions/handler.ts). During a first save, detach the pending cloud target and keep the source under the shared draft rules. Never use this header to choose the user. Deploy server support first, accepting omission by older clients and library forms during rollout. Updated editors must send the header on every such write.

**Distinguish a stale token from access denial.** [Shield runs before authentication](../start/kernel.ts). Its default CSRF handling can redirect. For editor JSON writes, [return](../app/exceptions/handler.ts) a distinct `403 E_BAD_CSRF_TOKEN` without a redirect. On that code or 401, check the session and refresh the XSRF cookie. With the same owner, offer manual retry using the fresh token without another login. Treat ordinary policy denials and missing resources separately. Never infer logout from a generic 403, 404 or failed request.

**Protect other tabs.** When the server confirms `DELETE /logout`, write a new opaque value to `fanzines-last-logout` in `localStorage`, then broadcast logout. Store no account or document data in this marker. Keep it separate from [`fanzines-draft-owner`](../inertia/utils/draft_session.ts). Expiry, cached pages, failed requests and ordinary sign-in never change it. Failure to write the marker must not prevent logout or the broadcast.

- When the owner opens a private project, hold the current marker in memory. Compare it again on focus, resume, `pageshow` and a null session result, before accepting any delayed response. A changed marker or a different verified account takes precedence over expiry. Hide the project, clear clean editors and lock unsaved work against viewing, export and writes. Invalidate outstanding callbacks.
- Hide the canvas and disable export before the page freezes or enters the back/forward cache. On restoration, check the marker and the session before revealing private work. If the marker changed, is unreadable or the restored session is missing or uncertain, require fresh verification of the original owner. In a continuously active editor, disconnection still allows editing and passive expiry still allows backup.
- Replace the forced reload in [draft session handling](../inertia/utils/draft_session.ts) and the blanket reset in the [layout](../inertia/layouts/fanzines.vue) so sign-in from another tab preserves pending edits. Recheck the owner before unlocking and recording the current marker. If separate sign-in is unavailable, offer a backup before leaving while the original creator still has access.

## Cloud save rules

Use one connectivity observer per mounted [editor](../inertia/components/zine/zine_editor.vue). Keep persistence decisions in [use_cloud_zine.ts](../inertia/composables/use_cloud_zine.ts). The [browser connectivity signal](https://developer.mozilla.org/en-US/docs/Web/API/Navigator/onLine) is a hint. Only a server response confirms a save.

1. **Track edits.** Compare committed content with the last acknowledged signature. Keep the 2.5-second debounce. Cancel an unsent update after a complete undo. Protect pending canvas text independently and save it on commit without stealing focus.
2. **Capture once per attempt.** Retain snapshot images until the request settles. Check connectivity and editor identity before preparation, before each upload and before sending the document. Apply this to the timer, visibility flush, Save now, keyboard shortcuts, Share and follow-up writes.
3. **Serialize.** Reuse `activeSavePromise` and `cloudContextVersion`. On reconnect cancel the debounce, let any earlier request settle and re-evaluate even if it failed during the disconnect. Ignore stale results after switching, unmount or account change. Coalesce repeated events into one eligible update.
4. **Decide which operation may resume.** Only a versioned `PATCH /zines/:id` and its prerequisite asset uploads can wait without `failedSave` when skipped or interrupted by a known disconnect. Retry once for the verified owner if still pending. If the server is unreachable while the browser reports online, set `failedSave` and offer explicit retry. Keep create, copy, sign-in and publication manual after interruption. If create or copy stopped before dispatch, offer backup and retry. If dispatched with no response, set `failedSave` and direct the creator to check My fanzines first. Only **Retry copy** repeats a failed copy.
5. **Account for lost responses.** If the server may have committed a PATCH, keep its outcome unresolved even when Undo matches the old signature. On the next eligible attempt send the latest snapshot with the original version guard, even in that Undo case. A 409 means the server advanced, possibly because the first write succeeded. Preserve edits and enter conflict resolution. Never force an overwrite.
6. **Acknowledge exactly what was sent.** Update the confirmed version and snapshot signature. If edits arrived meanwhile, send the newer snapshot using that version. Show **Saved** only when the latest work is confirmed, with no pending text, request or unknown outcome. Publishing remains an explicit, separate action.

Keep the existing server checks for document ownership, image reservations, limits and draft versions. Offline skips and expected interruptions emit no cloud failure event or exception, even when the UI requires manual recovery. Preserve diagnostics for real failures, distinguishing manual, automatic, copy and share-triggered saves. Exclude document contents, personal details, credentials and signed URLs.

## Backups and leaving

- Route all recovery downloads through the [validated backup path](../inertia/utils/fanzine_browser.ts). The current status bar omits `beforeDiscard`. Capture the latest title, text, layout, photos and shape fills. Retain the original bytes for [images](../inertia/utils/zine_image_cache.ts) referenced by the canvas, Undo, Redo and in-flight exports. A cloud image deleted and restored offline must remain usable if it had loaded.
- Reopen the generated bytes with the importer before offering the file for recovery. Keep the existing timeout. On missing images, failed validation or timeout, keep the editor open and explain how to recover. Never export a partial backup. A download request cannot prove the user kept the file. It clears neither unsaved status nor the source.
- Protect pending edits, unfinished writes, unresolved outcomes and failed saves on in-app navigation, reload, browser history and app updates. Keep [Back and Forward handling](../inertia/composables/use_cloud_navigation.ts) independent of Inertia’s cancelable visit event. Allow Stay, backup from the editor or explicit departure. Cancellation or failed navigation preserves the document and history position.
- Request the [native close warning](https://developer.mozilla.org/en-US/docs/Web/API/Window/beforeunload_event) only while work is at risk. Browsers choose the wording and may omit the prompt on mobile. Show privacy and download guidance in the editor. A completed local write alone never triggers a recurring close warning.

## Delivery and verification

[Phase 1 · Protect open editors](#phase-1-protect-open-editors) · [Phase 2 · Unify local drafts](#phase-2-unify-local-drafts) · [Phase 3 · Enable anonymous offline startup](#phase-3-enable-anonymous-offline-startup)

Work through each checklist in order. Complete its acceptance criteria and the [shared checks](#acceptance-checks) before enabling the next phase. Extend the linked suites as you implement each task. Check it off only after its pass conditions are verified.

Use the same example across phases. Save a local draft **A** with a title, text, photo and shape fill. Give one account cloud drafts **B** and **C**. Publish a snapshot of B once. Use a second account to test switching. Give each project distinct content so a wrong save destination is visible.

### Phase 1. Protect open editors

**Outcome.** An already-open cloud zine stays editable through a disconnection. Its unsent changes live only in that tab. Keep the existing local draft keys and startup behavior during this phase.

- [ ] **1.1 Add server checks first.** Wire the [session and write contracts](#checking-the-account) into [routing](../start/routes.ts) and [exception handling](../app/exceptions/handler.ts). Check the expected user after authentication and before throttles, reservations or writes. Handle `412 E_ACCOUNT_CHANGED` without reporting an exception. Support older clients without the header. Deploy and verify this contract before enabling reconnect saves.
- [ ] **1.2 Bind the editor to its owner.** Capture the owner at open or explicit save. Pass it through [request headers](../inertia/utils/http.ts) on uploads, create, copy, update and [publication](../inertia/components/zine/share_zine_modal.vue). Replace forced reloads and unconditional resets with the [logout marker and owner checks](#checking-the-account). Mask private content on suspension and check for missed logouts before revealing it. Invalidate callbacks when the owner or project changes.
- [ ] **1.3 Serialize cloud updates.** Feed the existing [connectivity signal](../inertia/composables/use_pwa.ts) into [autosave](../inertia/composables/use_cloud_zine.ts). Route the timer, visibility flush, shortcut, Save and Share through the [same save rules](#cloud-save-rules). Track pending text, the submitted snapshot, version and uncertain responses. Resume only eligible updates after earlier requests settle.
- [ ] **1.4 Protect the recovery copy.** Retain original image bytes across [Undo and Redo](../inertia/composables/use_design_history.ts), [store snapshots](../inertia/composables/use_zine_store.ts) and exports. Release unused references when work finishes. Route every recovery download through [archive validation](../inertia/utils/fanzine_browser.ts), including the status bar.
- [ ] **1.5 Guard the editor exits.** Connect [save status](../inertia/components/zine/cloud_save_status.vue), [navigation](../inertia/composables/use_cloud_navigation.ts) and app updates to the same unsaved state. Show offline, sign-in, retry, conflict and locked states in Design and Review. Keep [background account checks](#refreshing-account-controls) out of the leave guards. Prevent [imports](../inertia/composables/use_fanzine_file.ts) from mutating a cloud canvas. Keep it open until phase 2 provides the safe local switch.

#### Phase 1 acceptance criteria

| Task and coverage                                                                                                                                          | Exercise                                                                                                                                                                                  | Pass condition                                                                                                                                                                                                                                                                                            |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1.1–1.2 · [Assets](../tests/functional/image_quota.spec.ts) and [publication](../tests/functional/zine_publishing.spec.ts)                                 | Check signed-in and anonymous sessions. Switch accounts between verification and each kind of write. Exercise an old client and a library form.                                           | The uncached session response contains the user ID or null. A mismatch returns `412 E_ACCOUNT_CHANGED` without counting against rate limits or quota, storing bytes, changing either account’s data or reporting an exception. Legacy requests still enforce ownership and version rules.                 |
| 1.2 · [Private history](../tests/browser/cloud_zines.spec.ts)                                                                                              | Exercise 401, stale CSRF, policy denial, missing resource, explicit logout, account switch and Back.                                                                                      | 401 pauses saving. A stale token returns `403 E_BAD_CSRF_TOKEN` without redirect. The same owner can retry after refresh. Passive expiry in a live tab permits backup. Logout or switch hides B and blocks export and writes. Only its owner can unlock edits. A generic denial never signs the user out. |
| 1.2 · Missed logout                                                                                                                                        | Suspend a tab with unsaved B, sign out in another tab, suppress the broadcast and restore B from the back/forward cache. Repeat with blocked storage, a failed logout and passive expiry. | Only confirmed logout updates the marker. A missed logout still locks B despite a stale response. Blocked storage never prevents logout. An ambiguous restore hides B and blocks export until the owner returns. A failed logout leaves a live editor usable.                                             |
| 1.3 · [Autosave](../tests/browser/cloud_autosave.spec.ts)                                                                                                  | Open B and C in separate tabs. Disconnect during an upload or update to B, type, hide the tab and repeat online events. Edit during retry. Leave C clean.                                 | No new cloud requests or failure alerts while offline. One eligible retry per pending update, followed only by newer edits. Reload shows the latest confirmed content. A, the published reader and the clean tab are unchanged. No cloud snapshot enters IndexedDB.                                       |
| 1.3 · Retry and conflict                                                                                                                                   | Undo before dispatch, then lose a PATCH response after commit and undo. Simulate 409, quota, 429, server failure, unreachable server while online and a lost create or copy response.     | Undo cancels an unsent edit. An uncertain update keeps its version guard and detects the committed write as a conflict. No false Saved label, forced overwrite, automatic replay of a rejected request or duplicate create. Only Retry copy repeats a copy.                                               |
| 1.4 · [Backup](../tests/browser/draft_backup.spec.ts), [images](../tests/browser/r2_images.spec.ts) and [history](../tests/browser/design_history.spec.ts) | Delete a loaded photo offline, undo, type and download. Repeat with an unavailable image, invalid archive and timeout.                                                                    | Reopening restores text, photo and fill bytes. Failure offers no partial file and returns control within the existing 30-second limit. Download never clears the dirty state.                                                                                                                             |
| 1.5 · [Editor exits](../tests/browser/cloud_autosave.spec.ts)                                                                                              | Try Back, Forward, reload, locale change, update, import and a failed visit with pending text or an in-flight save.                                                                       | Staying preserves edits, focus, URL and history position. No file contents reach B. A clean save permits departure without another warning.                                                                                                                                                               |

### Phase 2. Unify local drafts

**Outcome.** One shared draft survives account changes. Phase 1 must protect private work before the shared slot becomes active. Release the new Home, editor, privacy notice and legacy recovery together.

- [ ] **2.1 Preserve existing records.** Reuse the `guest` keys in [fanzines-local](../inertia/utils/local_draft_idb.ts). Add [recovery for legacy data](#migration-without-losing-existing-work) on Home and in the editor. Keep owner verification for `user:<id>` records and retain [older handoffs](../inertia/utils/cloud_handoff_idb.ts) used by existing tabs and Reader Remix.
- [ ] **2.2 Switch readers and writers together.** Give the [editor](../inertia/pages/editor.vue) a stable local key. Use the same slot for [Home](../inertia/pages/home.vue) and the [local queue](../inertia/composables/use_local_draft.ts). Remove account-triggered resets for this slot. Distinguish empty, unavailable, corrupt and stale records. Keep revision checks on every write, replacement, promotion and clear. Preserve pending text and reuse unchanged image bytes.
- [ ] **2.3 Implement [privacy and sign-out](#privacy-and-sign-out).** Update the [privacy text](../resources/lang/en/legal.json) in each locale. Show the notice on the first meaningful edit and remind once on departure if needed. Offer Keep, Download and separately confirmed Remove in the persistent layout after [logout](../app/controllers/sessions_controller.ts). Broadcast only successful removal and recheck the revision on focus and history restoration.
- [ ] **2.4 Check the destination before switching.** Handle New, starter links, files and permitted [remixes](../inertia/pages/zines/show.vue) in the [editor](../inertia/components/zine/zine_editor.vue). Check A before replacement. From B, use [push for New](#entering-the-editor) and [replace for import](#opening-a-file-while-editing-a-cloud-zine). Keep both transitions local, including backup of A and temporary editing if storage fails. Detach B only after success. When applying a template inside B, name B in the confirmation and edit it in place.
- [ ] **2.5 Replace duplicate sign-in archives.** Update the [redirect validator](../app/validators/social_auth.ts), [OAuth controller](../app/controllers/social_auth_controller.ts) and [Inertia flash](../app/middleware/inertia_middleware.ts) together. For a blank canvas, return to the editor without a save intent. Persist nonempty drafts before leaving. Consume the [sign-in intent](#returning-from-google-sign-in) once, only when the callback, account and revision match. Keep unrelated login, library and Pro redirects intact.
- [ ] **2.6 Finish the first save safely.** Separate the pending server ID from the active cloud editor in [cloud saving](../inertia/composables/use_cloud_zine.ts). Delay the URL change and local cleanup until the [latest snapshot is confirmed](#creating-and-finishing-the-first-save). Catch up using the returned ID. Cancel stale actions on replacement or account change. Open Share only for that project and require separate publication confirmation.

#### Phase 2 acceptance criteria

| Task and coverage                                                                                                      | Exercise                                                                                                                                                                                  | Pass condition                                                                                                                                                                                                                                                                                                                                     |
| ---------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 2.1 · [Local drafts](../tests/browser/local_drafts.spec.ts)                                                            | Start with old guest and account drafts, images, revisions, a pending remix and an ambiguous legacy archive. Repeat without A.                                                            | A is available without migration or duplication. Only the verified owner can find and export their old draft, even with no shared draft. Restoration asks before replacing A. Originals survive. Ambiguous archives never upload automatically.                                                                                                    |
| 2.2 · [Recovery](../tests/browser/local_drafts.spec.ts) and [reset](../tests/browser/editor_reset.spec.ts)             | Start empty, then sign in while typing and reload. Test blocked reads, missing images, an [aborted transaction](../tests/helpers/local_drafts.ts) and a stale clear across tabs.          | An empty slot offers Create new. Continue restores committed title, text, layout and images across identities. Typing survives account refresh. Failed writes preserve the last revision. Blocked reads allow no writes. Clearing corrupt data requires a known revision and separate confirmation. A stale tab cannot recreate or overwrite work. |
| 2.3 · Shared device notice                                                                                             | Start with text, a file, a template or a remix. Leave without acknowledging the notice, then repeat after acknowledgement, replacement and sign-out.                                      | The notice explains shared access, possible loss and backup. Acknowledgement survives only for that tab and draft. A failed write never displays Saved on this device.                                                                                                                                                                             |
| 2.3 · [Logout](../tests/browser/cloud_zines.spec.ts) and [local history](../tests/browser/local_drafts.spec.ts)        | Update the account-specific draft and blank-after-logout expectations. Test Back, another tab, dismissal, download, failed logout, failed deletion and removal with clean and dirty tabs. | Signing out succeeds independently of storage. Choices appear only after server confirmation. Dismissal and download keep A accessible across logins. Removal clears matching clean tabs and stops dirty tabs from writing. Private B and legacy account records stay protected.                                                                   |
| 2.4 · [File import](../tests/browser/fanzine_file.spec.ts)                                                             | With B dirty and A stored, cancel at each step, back up each separately, then import offline via picker, shortcut, drop and OS launch. Race a write to A and deny storage.                | Both backups reopen independently. Cancellation and stale writes preserve both projects. A successful import opens locally with fresh history and no upload to B. Temporary mode leaves A untouched. Remix checks before replacing A.                                                                                                              |
| 2.4 · [New and Back](../tests/browser/editor_reset.spec.ts)                                                            | Choose New from B with A present. Cancel, then confirm. Try Back offline and retry online after B has changed.                                                                            | Cancellation keeps both projects. New opens a separate local entry. Failed Back leaves local work intact. A successful Back fetches the latest authorized B without replaying stale props.                                                                                                                                                         |
| 2.4 · [Template destination](../inertia/composables/use_zine_templates.ts)                                             | Open a starter link with A stored. Separately, apply a template inside B, including a blank cloud draft. Cancel and confirm each action.                                                  | The starter link checks before replacing A. In B, confirmation names B even when blank. Cancellation changes nothing. Applying keeps B’s URL and save target and leaves A intact.                                                                                                                                                                  |
| 2.5 · [Google sign-in](../tests/browser/auth/social_auth.spec.ts) and [Pro](../tests/browser/auth/pro_handoff.spec.ts) | Exercise blank sign-in, a valid Save or Share, denial, Back, unrelated login, an already signed-in tab, copied tab, stale revision, expiry, missing flash and unavailable storage.        | A blank editor returns with no upload, save intent or quota use. A matching Save or Share restores the canvas before creating one draft. Pro and library sign-ins keep their intended destinations. No second archive is written for sign-in. Unmatched returns never upload or publish. A failed draft write keeps the editor open for backup.    |
| 2.6 · [Creation](../tests/browser/cloud_zines.spec.ts) and [locale changes](../tests/browser/locale_switch.spec.ts)    | Type during creation, interrupt the follow-up, then retry. Also lose the create response, reload, replace the project, change locale or account and try Share while typing.               | Retry updates a known ID. An uncertain create prompts a library check, as does a new cloud save from any recovered draft. Newer local revisions survive. Only a completed save switches the URL and retires the matching source. A temporary project never clears A. No late response redirects, steals focus or publishes.                        |

### Phase 3. Enable anonymous offline startup

**Outcome.** After one successful cache warm-up, creators can start local work offline even if they previously visited only My fanzines. Phase 2 must be complete so an unverified start and later account refresh use the same local slot and mounted editor.

- [ ] **3.1 Prepare a complete offline build.** Generate the [hashed asset list](#preparing-the-offline-cache), including the static template and house zine images. Align the build ID across Vite, the production worker and the test runner. Extend [registration](../inertia/composables/use_pwa.ts) to warm anonymous localized Home and editor HTML from any entry point, including the library.
- [ ] **3.2 Restrict the [service worker](../public/sw.js).** Stage each build separately. Replace unconditional activation cleanup with a check that the replacement cache is complete. Purge old personalized entries. Preserve the anonymous build through sign-in and logout. Restrict offline page fallback to anonymous Home and local editor navigations.
- [ ] **3.3 Restore the intended local action.** Implement [locale selection and query handling](#opening-a-cached-page) for direct visits, installed launches, shortcuts and OS file opens. Guard failed public Inertia navigation in the [layout](../inertia/layouts/fanzines.vue). Support [New from My fanzines](../inertia/pages/zines/index.vue) and explain when required assets are unavailable.
- [ ] **3.4 Reconcile identity without remounting.** Start the fallback unverified. Gate [startup and `beforeUpdate` analytics](../inertia/app.ts) on verified identity. Tag the [account-only partial reload](#refreshing-account-controls). Skip leave prompts, input locking and navigation errors for that request alone. Refresh [permissions](../app/middleware/inertia_middleware.ts) for the verified user only.
- [ ] **3.5 Exercise a real offline launch.** Extend the [PWA tests](../tests/browser/pwa.spec.ts) and [worker helper](../tests/helpers/pwa.ts) to wait for the complete build. For the identity check, keep test analytics intercepted while allowing `/sw.js` through the [analytics helper](../tests/helpers/browser_analytics.ts). Leave existing network-failure tests isolated from the worker.

#### Phase 3 acceptance criteria

| Task and coverage                                                          | Exercise                                                                                                                                                                                                   | Pass condition                                                                                                                                                                                                                                                    |
| -------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 3.1 · [PWA startup](../tests/browser/pwa.spec.ts)                          | Visit only My fanzines, wait for a complete cache, close all tabs and launch offline. Open a photo template and the house zine in turn. Save, reload, download and reopen each.                            | Both projects restore their image bytes on a first offline visit to the editor. A fresh profile never claims offline readiness.                                                                                                                                   |
| 3.1–3.2 · Upgrade                                                          | Compare the generated list and build ID used by Japa and the built app for the same client output. Activate a new worker with a missing chunk or placeholder image, then complete the upgrade.             | The hashed list is reachable and matches the cached HTML. An incomplete update leaves the last complete version launchable. Only a complete replacement becomes active and eligible to retire its predecessor.                                                    |
| 3.2 · [Cache isolation](../tests/browser/pwa.spec.ts)                      | Inspect Cache Storage around logout and account switch. Update the old Home and visited privacy-page expectations. Try login, a private edit URL and a real server error.                                  | Offline Home loads anonymously after logout. Login, private URLs and a previously visited `/en/privacy` all show the generic offline page. No private data, identity, flash or Inertia JSON reappears. A private URL never opens A. Server errors remain visible. |
| 3.3 · [Launch and navigation](../tests/browser/pwa.spec.ts)                | Drop connectivity with My fanzines open. Try New with A present, Continue and a starter link. Simulate a network failure while the browser reports online.                                                 | The requested action survives fallback. A is protected before replacement. New creates no server record or quota usage. When the editor is unavailable, New leaves the current page intact.                                                                       |
| 3.3 · [Manifest launches](../public/manifest.webmanifest)                  | Warm only one locale at a time from the library. Offline, try the unprefixed start URL, shortcut and file action in each of the four locales. Also request an explicit uncached locale.                    | Each manifest launch uses the last complete locale, matching translations and localized URL. The source survives and a queued file opens once. A direct uncached locale shows the fallback.                                                                       |
| 3.4–3.5 · [Session identity](../tests/browser/posthog_persistence.spec.ts) | Reconnect while typing with a valid, expired or changed session. Delay one result until after the next account check.                                                                                      | Cached HTML causes no false logout or analytics reset. The latest verified account alone controls permissions and analytics. Confirmed guest props need no second request. No automatic upload occurs.                                                            |
| 3.4 · [Editor focus](../tests/browser/pwa.spec.ts)                         | Refresh account controls with pending text and a pending or failed local write. Interrupt the refresh. Then try a real departure.                                                                          | No leave prompt, inert editor, lost keystrokes or navigation error during refresh. Focus, selection, undo history and the write queue survive. A real departure still protects unsaved work.                                                                      |
| 3.5 · End-to-end recovery                                                  | On the built app, close all tabs after warm-up. Relaunch offline, edit A, download it, close again and reopen offline. Compare Continue with the file reopened in a separately warmed, signed-out profile. | The service worker controls both launches. Both copies contain the latest text and images. No account is required, no cloud draft is created and neither B nor C appears offline.                                                                                 |

### Acceptance checks

For each phase, record the revision tested, commands, actual pass and failure counts, skipped cases and remaining gaps. A filter that runs zero tests provides no evidence.

- **Automated coverage.** Use the [isolated test setup](../tests/bootstrap.ts) with dedicated SQLite and file storage. Run `npm run typecheck`, `node ace test unit`, affected functional tests and the linked Japa browser suites on Chromium and WebKit. For example, run `node ace test browser --files=cloud_autosave --browser=chromium` for phase 1. Inspect requests, persisted revisions and reopened files alongside the UI.
- **User experience.** Update [all four locales](../resources/lang) in the phase that changes the behavior, including help and privacy copy. Check [translation parity](../inertia/tests/i18n.spec.ts), keyboard access, focus and status announcements at phone, landscape and desktop sizes. Verify expected offline interruptions produce no failure reports and real errors omit private content.
- **Installed and offline behavior.** For phase 3, prepare client assets for the [PWA suite](../tests/browser/pwa.spec.ts) before the [CI test step](../.github/workflows/ci.yml). Run `npm run build` separately. Serve the built app in isolation with the real worker enabled. Wait for [worker control](../tests/helpers/pwa.ts) and cache completion before disconnecting. The [journey helper](../tests/helpers/e2e_editor.ts) blocks service workers, so its results alone cannot verify offline startup. Verify installed shortcuts, OS file opening where supported, app switching and return from sign-in on an installed mobile PWA before claiming device coverage.
- **If a check fails.** Keep the next phase disabled. Preserve existing records, compatibility readers and the last usable anonymous build. Reproduce the failed check with isolated test data and rerun it after the fix.

**Separate follow-ups.** Measure upload throughput and rate limits independently. The authenticated [upload throttle](../start/limiter.ts) currently permits 30 requests per minute. Evaluate bounded uploads and deduplication by content hash, including shape fills and partially completed batches. Preserve per-editor reservations and quota enforcement. Concurrency, throttle changes and a server-side Remix redesign remain separate decisions.
