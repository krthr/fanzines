# Fanzines

A browser-based editor for designing, previewing, and exporting foldable 8-page zines on a single A4 sheet — live at [fanzines.app](https://fanzines.app).

![Fanzines editor showing the eight page thumbnails on the left, the active page canvas in the center, and element controls on the right](public/images/editor-shot-en-1200.webp)

## What Fanzines Does

- **8-panel single-sheet zine editor** — lay out front cover, pages 1–6, and back cover with photos, text, geometric shapes, and page layout presets.
- **Automatic A4 imposition** — arranges all eight panels on a 297 × 210 mm landscape A4 sheet (including rotating the top row 180°) so they read in order after folding.
- **Print-ready PDF export** — exports a 300 DPI PDF with cut and fold guides straight from the browser.
- **Local-first editing** — no account required; drafts and uploaded images stay in your browser.
- **Optional Google sign-in** — OAuth 2.0 authentication and role-based permissions for account features.
- **Multilingual** — available in Spanish (`/`), English (`/en`), French (`/fr`), and Brazilian Portuguese (`/pt-br`).

## Tech Stack

| Layer | Technologies |
| --- | --- |
| **Backend** | [AdonisJS 7](https://adonisjs.com/), Lucid ORM + SQLite (`better-sqlite3`), Ally (Google OAuth), Bouncer, Drive, i18n |
| **Frontend** | [Inertia 5](https://inertiajs.com/) + [Vue 3](https://vuejs.org/) (SSR enabled), Vite, [Konva](https://konvajs.org/) (`vue-konva`), [jsPDF](https://github.com/parallax/jsPDF), GSAP |
| **Testing & Quality** | [Japa](https://japa.dev/) (unit, functional, and Playwright browser suites), ESLint, Prettier, TypeScript (`tsc` & `vue-tsc`) |

## Prerequisites

- **Node.js `>= 24.0.0`** (Node 26 is used in CI and Docker; run `nvm use` or `fnm use` to pick up [`.nvmrc`](.nvmrc)).
- **npm** (comes with Node.js).
- **AdonisJS Plus registry token** — this repository depends on `@adonisplus/*` packages (`@adonisplus/persona`, `@adonisplus/permissions`, and `@adonisplus/flow`) hosted at `https://plus.adonisjs.com/registry/` (configured in [`.npmrc`](.npmrc)). Before running `npm install`, add your token to your **user-level** `~/.npmrc` (never commit tokens to the repository's `.npmrc`):

  ```ini
  //plus.adonisjs.com/registry/:_authToken=YOUR_ADONISJS_PLUS_TOKEN
  ```

## Quick Start

1. **Clone the repository and install dependencies**

   ```bash
   git clone https://github.com/krthr/fanzines.git
   cd fanzines
   npm install
   ```

   If you use an AI coding agent, run `npm run skills:sync` to install the project skills and AdonisJS Flow docs. T3 runs this step automatically when it creates a worktree.

2. **Create your `.env` file and generate an `APP_KEY`**

   ```bash
   cp .env.example .env
   node ace generate:key
   ```

   > You can leave `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` set to `placeholder` unless you are testing Google sign-in locally.

3. **Run database migrations and seeders**

   ```bash
   node ace migration:run
   node ace db:seed
   ```

   This creates the local SQLite database at `./tmp/db.sqlite3` and seeds the default `admin` role and its permissions.

4. **Start the development server**

   ```bash
   npm run dev
   ```

   Open [http://localhost:3333](http://localhost:3333) (Spanish, default) or [http://localhost:3333/en](http://localhost:3333/en) (English). The zine editor is at `/editor` (or `/en/editor`).

## Environment Variables

All server-side variables are validated at startup in [`start/env.ts`](start/env.ts).

| Variable | Required | Default / Example | Description |
| --- | --- | --- | --- |
| `NODE_ENV` | Yes | `development` | `development`, `production`, or `test` |
| `HOST` | Yes | `localhost` | Server bind host |
| `PORT` | Yes | `3333` | Server port |
| `TZ` | No | `UTC` | Process timezone |
| `APP_NAME` | No | `fanzines` | Service name reported to telemetry and logs |
| `APP_VERSION` | No | `0.0.0` | Release version reported to OpenTelemetry and PostHog source maps |
| `APP_ENV` | No | `development` | Deployment environment label (`development`, `staging`, `production`) |
| `LOG_LEVEL` | Yes | `info` | Pino logger level |
| `APP_KEY` | Yes | *(generate via Ace)* | App encryption key (`node ace generate:key`) |
| `APP_URL` | Yes | `http://localhost:3333` | Public base URL (used for OAuth callback URLs) |
| `SESSION_DRIVER` | Yes | `cookie` | `cookie`, `memory`, or `database` |
| `DB_DATABASE` | Yes | `./tmp/db.sqlite3` | Path to the SQLite database file |
| `DRIVE_DISK` | Yes | `fs` | Select `fs` for local storage or `r2` for Cloudflare R2 |
| `DRIVE_LOCATION` | No | `./storage` | Filesystem uploads directory (`/storage` in the Docker image) |
| `R2_ENDPOINT` | For R2 | `https://<account-id>.r2.cloudflarestorage.com` | S3 endpoint for the bucket's jurisdiction, without the bucket name |
| `R2_BUCKET` | For R2 | `fanzines-assets` | Private bucket dedicated to this environment |
| `R2_ACCESS_KEY_ID` | For R2 | *(empty)* | Bucket-scoped S3 access key ID |
| `R2_SECRET_ACCESS_KEY` | For R2 | *(empty)* | Corresponding server-only S3 secret |
| `TRUST_CLOUDFLARE_HEADERS` | No | `false` | Use Cloudflare country and visitor IP headers for Pro pricing and checkout. Enable only behind a trusted Cloudflare ingress. |
| `LIMITER_STORE` | No | `database` | Rate-limiter backing store (`database` or `memory`) |
| `GOOGLE_CLIENT_ID` | Yes | `placeholder` | Google OAuth client ID (placeholder works if not testing OAuth) |
| `GOOGLE_CLIENT_SECRET` | Yes | `placeholder` | Google OAuth client secret |
| `POSTHOG_PROJECT_TOKEN` | No | *(empty)* | Optional PostHog project token (`phc_...`); enables client/server analytics, error tracking, and PostHog OTLP export |
| `POSTHOG_HOST` | No | *(empty)* | Optional PostHog ingestion host (e.g. `https://us.i.posthog.com` or `https://eu.i.posthog.com`) |
| `POSTHOG_SUPPORT_API_KEY` | No | *(empty)* | Server-only personal API key scoped to `ticket:write` for the support project |
| `POSTHOG_SUPPORT_EMAIL_CONFIG_ID` | No | *(empty)* | ID of the verified sender in PostHog Support → Settings → Email channel |
| `POSTHOG_API_KEY` | No | *(empty)* | Build-time PostHog personal API key (`error_tracking:write`) for uploading Vite source maps |
| `POSTHOG_PROJECT_ID` | No | *(empty)* | Numeric project ID for the support form at runtime and Vite source map uploads at build time |
| `OTEL_SAMPLING_RATIO` | No | `1` | OpenTelemetry trace sampling ratio (`0` to `1`) |
| `OTEL_POSTHOG_METRICS_ENABLED` | No | `false` | Set to `true` to also export OpenTelemetry metrics to PostHog |
| `OTEL_EXPORTER_OTLP_ENDPOINT` | No | *(empty)* | Optional custom OTLP collector endpoint (overrides PostHog OTLP export) |

To test Google OAuth locally, create an OAuth 2.0 Client ID in Google Cloud Console and add `http://localhost:3333/oauth/google/callback` as an authorized redirect URI.

### Regional Pro pricing

Edit [the Pro catalog](resources/pricing/pro.json) to set both the Pro page and Polar checkout prices. Each market lists uppercase country codes, a currency, and two **integer amounts in Polar minor units**. For example, this entry charges 19,900 COP per year or 59,900 COP for lifetime access.

```json
{ "countries": ["CO"], "currency": "COP", "annual": 1990000, "once": 5990000 }
```

- Add a country to an existing group or create a new market. Each country can appear only once. Remove a country to restore the default price and delete any empty group. Two markets can charge different amounts in the same currency.
- Keep `default.currency` aligned with Polar's default payment currency. Check [Polar's price limits](https://polar.sh/docs/features/fixed-pricing) before publishing. Use cents for USD and centavos for COP. Zero-decimal currencies such as JPY use whole units.
- Enable [Cloudflare IP Geolocation](https://developers.cloudflare.com/network/ip-geolocation/), restrict the origin to trusted Cloudflare traffic, and ensure the proxy preserves `CF-IPCountry` and `CF-Connecting-IP` before setting `TRUST_CLOUDFLARE_HEADERS=true`. Missing or unrecognized countries and disabled header trust use the default price. The interface language only affects formatting.
- The server rereads the file for public page metadata, Pro page visits, new checkouts, `/llms.txt` and `/pricing.md`. Both text documents are publicly cacheable for one hour. For live updates in Docker, mount a directory containing `pro.json` read-only at `/app/resources/pricing` on every instance and replace the file atomically on the host. Otherwise rebuild the image to ship edits. Invalid catalogs block pricing and checkout.
- A changed quote sends the buyer back to review the new price. Existing Polar checkout sessions and subscriptions retain their original terms. Test both product IDs in Polar sandbox before rollout.

### Observability & PostHog

- **Analytics & error tracking**: When `POSTHOG_PROJECT_TOKEN` and `POSTHOG_HOST` are set, the browser SDK uses `localStorage+cookie` persistence and sends requests through `/ingest`. The server also sends analytics and exceptions to PostHog.
- **Session replay and profiles**. The browser requests person profiles for guests and signed-in visitors (`person_profiles: 'always'`). When replay is enabled in PostHog, the SDK records sessions with text and form values masked and images and editor canvases blocked.
- **Editor heatmaps**. PostHog collects heatmap data on the public editor URLs allowed in the project settings (`/editor` and `/*/editor`). The browser also limits element autocapture to clicks on those pages and masks element text and attributes.
- The [support form](#support-email) opens PostHog email tickets. The floating chat widget stays disabled.
- **OpenTelemetry (`@adonisjs/otel`)**: Server-side traces and Pino logs are exported via OTLP to PostHog (`/i/v1/traces` and `/i/v1/logs`) when `POSTHOG_PROJECT_TOKEN` is configured. Set `OTEL_POSTHOG_METRICS_ENABLED=true` to also export metrics, or set `OTEL_EXPORTER_OTLP_ENDPOINT` to send telemetry to a custom OTLP collector instead.
- **Production Vite source maps (optional)**. Coolify passes `POSTHOG_PROJECT_ID`, `POSTHOG_HOST`, `SOURCE_COMMIT` and the build-only `POSTHOG_API_KEY` (a personal key with `error_tracking:write`) as BuildKit secrets. If either the key or project ID is missing, Vite skips source maps.

  The PostHog plugin uploads hidden client and SSR maps and deletes them before serving. The release version comes from `APP_VERSION`, `SOURCE_COMMIT`, or `GIT_SHA`, in that order. To build directly with Docker, run

  ```bash
  DOCKER_BUILDKIT=1 docker build \
    --secret id=ADONISJS_PLUS_TOKEN,env=ADONISJS_PLUS_TOKEN \
    --secret id=POSTHOG_API_KEY,env=POSTHOG_API_KEY \
    --build-arg POSTHOG_PROJECT_ID=12345 \
    --build-arg POSTHOG_HOST=https://us.i.posthog.com \
    --build-arg APP_VERSION=1.0.0 \
    .
  ```

### Support email

1. In the [PostHog Support email channel](https://posthog.com/docs/support/email), connect the sending address, verify the domain and configure inbound forwarding so replies reach the same ticket.
2. Set `POSTHOG_HOST` (for example `https://us.i.posthog.com`), `POSTHOG_PROJECT_ID`, `POSTHOG_SUPPORT_EMAIL_CONFIG_ID` and `POSTHOG_SUPPORT_API_KEY` in the server runtime. Use a dedicated project-scoped personal key with `ticket:write`. Keep it out of the browser and the image build. The previous widget token can be removed.
3. After deployment, submit a test request to a mailbox you control. Check that the ticket is in the email channel, the original text is a private note, a public panel reply arrives by email and replying to that email updates the same ticket. Existing widget tickets keep their original channel.

The [Compose API](https://posthog.com/docs/api/conversations-3) immediately sends a localized acknowledgment to the entered address. Only the selected topic and an opaque request reference appear in the subject. The server attaches the message, optional name, topic, locale, entry point and sign-in status as a [private note](https://posthog.com/docs/api/conversations-2). Signed-in requests use the account ID for the PostHog identity. Guests use a pseudonymous reference. The form never attaches draft data or private URLs.

The form shows success only after both requests succeed. If the note fails, the acknowledgment may already have arrived. The form preserves the message and offers direct email to `info@fanzines.app`. Missing settings also show the direct email option. Requests are limited to five per 15 minutes per account or guest IP and independently per recipient address.

### Creator analytics

The [Creator growth dashboard](https://us.posthog.com/project/809090/dashboard/2496129) filters to `$host = fanzines.app` and excludes internal and test traffic. Set `APP_URL` to each deployment's actual URL. The server uses its host for all PostHog events, including Polar webhooks. Older server events without a host are excluded.

- **Weekly successful creators** counts distinct identities with a successful editor export or publication. Filter `zine_pdf_export_succeeded` to `surface = zine_editor` to exclude home and template downloads. A confirmed blank export inside the editor still has that surface. Use `export_format` to distinguish print, digital and social exports.
- **Activation** starts at `zine_editor_opened`. The first edit and the first edit on a second distinct page each count once per editor opening, even across resets, imports and template changes. Direct background color and texture changes count on the selected page. Applying a style to all pages gives no additional page credit. Loading a draft, applying a template, navigating pages, undo, redo and automatic text height changes do not count as edits. Elapsed time is measured from editor readiness.
- **Account conversion** uses separate guest and account funnels. The anonymous ID survives reloads. Sign-in links it to the account, and logout, session expiry or an account switch resets the previous identity. Retention uses signed-in edits only.
- **Reader conversion** counts reaching the back cover once per reader visit. Remix completion means the editor loaded the document. `zine_created_from_reader` requires a subsequent edit after a reader link or remix. Authors can remix their own work locally. Their previews and remixes are excluded from reader conversions.
- **Pro conversion** follows upgradeable quota failures through the upgrade prompt, Pro page, checkout and confirmed entitlement. The checkout return page alone does not count as payment.

Run `node ace test browser --files=posthog_persistence --browser=chromium` to check browser identity across reloads, Google sign-in, logout and session expiry with local interception. Keep document content, file names, titles and share links out of custom properties.

### Creator surveys

The editor shows one expandable question at a time without taking focus. It waits while a dialog, toast, text edit, drag, save or export is active. Input restarts the quiet period. The first eligible row wins. Any impression ends prompting for the lifetime of the loaded app, including Inertia navigation.

| Priority and PostHog draft | Trigger | Quiet period |
| --- | --- | --- |
| [Free plan limit](https://us.posthog.com/project/809090/surveys/01a26b75-0d22-0000-f48c-9a84bb4f7a68) | An outstanding upgradeable draft or image quota failure | 2 s |
| [Publication plans](https://us.posthog.com/project/809090/surveys/01a26b74-ff59-0000-a10b-e1e1dce6b3a9) | A new live publication, after closing Share. Updates to a live link are excluded. | 2 s |
| [First editor export](https://us.posthog.com/project/809090/surveys/01a26b74-c808-0000-40dd-c01a7fa0c499) | Successful nonblank PDF or social ZIP, after closing the ready dialog. Excludes samples, retries from the dialog and editable project backups. | 2 s |
| [Getting started](https://us.posthog.com/project/809090/surveys/01a26b74-f0b4-0000-0434-fdd51c61881e) | Fresh editor with no first edit. Editing, applying a starter, importing a draft or leaving cancels it. | 3 min |
| [Returning creators](https://us.posthog.com/project/809090/surveys/01a26b75-1a60-0000-4c61-acc921759f83) | First edit on a fresh canvas after choosing New fanzine from a signed-in library with saved work | 45 s |
| [Use case](https://us.posthog.com/project/809090/surveys/01a26b75-2823-0000-65fe-aa05bb873569) | First edit, sampled by a separate 5% PostHog audience flag | 45 s |

**Identity and privacy.** First export means first observed in this loaded app. A library start is a proxy for returning, even if both zines were started today. Survey prompts use the persistent PostHog ID, but the editor keeps its own eligibility state in memory. Reloading or opening another tab resets that state. Signed-in creators use the existing account ID. The one-time PostHog flags check prior responses, dismissals and a 30-day gap since any impression. Flag updates can lag.

The SDK keeps automatic surveys disabled. Capturing survey events through the SDK can write a seen marker to local storage. The app reads running API definitions and sends the [survey event contract](https://posthog.com/docs/surveys/implementing-custom-surveys) through the existing proxy using the [capture API](https://posthog.com/docs/api/capture). Only an explicit answer sends a response. Ratings are numeric, choices use the base label and optional feedback is limited to 400 characters. No draft fields, titles, URLs or automatic text capture are included. A creator can still type private information into an answer. Delivery is best effort, with no offline queue.

**Review and activation**

1. Keep the six API surveys unpublished until approved. Review the single question and inline translations for `en`, `es`, `fr` and `pt-br`, including choice order. Preserve IDs, question types, one-time scheduling, the 30-day gap and the use-case flag. The editor owns triggers. Leave URL, event and selector conditions empty.
2. Run `node ace test browser --files=creator_surveys --browser=chromium` locally. Tests use synthetic definitions, a fake token, an intercepted upstream and a browser clock. Never preview by submitting to the live project.
3. After approval, verify project 809090's survey setting and production configuration. Both `NODE_ENV` and `APP_ENV` must be `production`, with `APP_URL` and the browser on `https://fanzines.app` and the project's existing PostHog token and host configured. Deploy the reviewed code before launching one draft at a time. Verify the running definition and targeting flags, then monitor organic shown, dismissed and sent counts. Stop the survey in PostHog to remove it from new editor loads. Already open editors may retain their loaded definitions.

## Useful Commands

| Command | What it does |
| --- | --- |
| `npm run dev` | Start the AdonisJS + Vite dev server with HMR |
| `npm run build` | Build client/SSR bundles and compile TypeScript to `build/` |
| `npm start` | Start the compiled production server (`bin/server.js`) |
| `npm test` | Run all Japa test suites (`unit`, `functional`, `browser`) |
| `node ace test --suites=unit` | Run fast unit tests (editor math, shapes, layouts, i18n parity) |
| `node ace test --suites=functional` | Run backend functional tests |
| `node ace test --suites=browser` | Run Playwright end-to-end browser tests |
| `npm run lint` | Run ESLint across backend, Vue, and Flow AST rules |
| `npm run format` | Format files with Prettier |
| `npm run typecheck` | Type-check backend (`tsc`) and frontend (`vue-tsc`) |
| `node ace migration:run` | Run pending Lucid database migrations |
| `node ace db:seed` | Seed default roles and permissions |
| `node ace users:make-admin <email>` | Grant the `admin` role to an existing user by email |

> **First time running browser tests?** Install Playwright's Chromium binary once:
>
> ```bash
> npx playwright install chromium
> ```
>
> Tests automatically use [`.env.test`](.env.test) with an isolated SQLite database (`./tmp/test.sqlite3`), isolated storage (`./tmp/test-storage`), and a fake Google OAuth helper (`tests/helpers/fake_google_oauth.ts`).

### Local cross-device smoke tests

Use Node 26 and `npm ci`, then install the browsers and sign into e2e with your ChatGPT subscription once.

```sh
npx playwright install chromium firefox webkit
npx e2e login openai
npm run e2e
```

The runner copies app sources to a temporary directory, builds the client and SSR bundles without HMR, migrates fresh SQLite and starts Adonis on IPv4 loopback with a random port, temporary key, memory sessions and local file storage. It excludes dotenv files and live integration settings. Each invocation owns its server, database and output directory. Japa and its OAuth fake still run separately with `npm test`.

- `npm run e2e -- oauth` signs in through the app and Emulate's local Google account chooser in Chromium. It checks the callback and dashboard, rejects an unverified address and a missing state cookie, and restores four independent sessions. No Google credentials are needed.
- `npm run e2e -- matrix` inserts and undoes a shape in Chromium, Firefox and WebKit at 390×844, 667×320, 768×1024 and 1440×900.
- `npm run e2e -- touch` taps the controls in fresh Playwright contexts on the three smaller profiles. The e2e web engine only sets the viewport. Firefox supports touch but omits mobile layout emulation. These are desktop browser engines, without physical device or Safari coverage.
- `npm run e2e -- agent` asks ChatGPT to add a circle on Chromium desktop and visually verify it. This smoke test and the exploratory missions send synthetic screen content and screenshots to ChatGPT. Replay is disabled. A successful action must report positive model and action counts. A 401 requires repeating the login command.

The command prints the run directory under `.e2e/`. Inspect `matrix/` and `agent/` for `report.json`, `summary.md` and per-attempt screenshots, WebM recordings and Markdown traces under `results/`. Keep recordings and browser state private. Delete old run directories when finished.

#### Reusing the Google sessions

Only the temporary app gets the test Ally config and persona seeder. Emulate registers the exact loopback callback and serves authorization, token exchange and user info. There is no switch in the deployed app. After signup, the seeder grants complimentary lifetime Pro, gives both Pro and the Free quota account ten drafts, and assigns the administrator role. The Free account stays empty.

Within the OAuth stage of `scripts/e2e.ts`, use `await using page = await sessions.open(browser, 'pro')` with `free`, `pro`, `quota` or `admin`. Each call opens a fresh context and verifies the dashboard identity. State stays in memory and expires with the run. The runner saves a screenshot for each restored persona in the run directory.

### Local user journeys

Use the same install and browsers as the smoke tests. The default `npm run e2e` still runs the four smoke suites. Run `npm run e2e -- journeys` for all deterministic journeys without a model login. Pass one suite or journey name to narrow the run, for example `npm run e2e -- creator` or `npm run e2e -- cloud`.

| Suite | Journey | What to expect |
| --- | --- | --- |
| `guest` | `backup` | Start on Home, try folding, start blank, apply a layout, add text, a photo and a circle, undo and redo, reload, then move the editable file to a fresh context and re-export the edited copy. |
| `guest` | `rotation` | Edit with touch and keyboard through portrait, landscape and portrait again in all three engines. Recover the text after reload. |
| `guest` | `template` | Start a mini-comic and recover eight filled pages after reload. |
| `creator` | `cloud` | Hand a guest photo to Emulate sign-in. Continue in an independent session, recover a failed autosave, preserve a conflicting edit as a copy, log out and check access from a different account. |
| `creator` | `limits` | Try to duplicate a draft on Free at the ten-draft limit. Check the warning and the unchanged count after reload. |
| `creator` | `dashboard` | Duplicate an eleventh draft on Pro, then rename and delete the copy. No checkout. |
| `publishing` | `publish` | Publish with remix enabled. Double-tap to zoom and turn a page on an anonymous phone, remix, unpublish and check that a fresh visitor loses access while the remix retains its image. |
| `publishing` | `exports` | Compare an actual A4 sheet, eight-page digital PDF and five-slide carousel ZIP. Eight colours and an off-centre photo expose changes in order, placement and rotation. |

These run in Chromium unless listed otherwise. The template runs in e2e.com. The other journeys use the harness's Playwright contexts for native touch, files and separate logins. Rotation changes the viewport. The sessions never share an editor draft store. The runner stops at the first deterministic failure. Each run prints the private artifact directory, including the portable test file for `backup`. Downloads inspected in place expire with the browser context.

### Exploratory missions

After `npx e2e login openai`, run `npm run e2e -- explore` for six live ChatGPT missions. Run one with its name, for example `npm run e2e -- photographer`. All use Chromium viewport profiles.

| Name | Language and profile | Goal |
| --- | --- | --- |
| `first` | es desktop | Find the editor and make a moon cover. |
| `photographer` | pt-br phone | Caption a supplied synthetic photo. |
| `illustrator` | fr tablet | Illustrate a sun with a coloured circle. |
| `teacher` | en desktop | Find a classroom comic and review it folded. |
| `returning` | en desktop | Continue a local draft prepared through the editor. |
| `keyboard` | en desktop | Find and open the starter chooser using only allowed keys selected from visual observations. |

Only use synthetic fixtures. Browser requests stay on the temporary app during exploration. The e2e worker sends screen observations and masked screenshots to ChatGPT. Action replay is off. Provider token caching can still appear in the report. Check each mission's `summary.md` and `report.json` for model calls and its `findings.json` for the goal, actual steps, obstacles, visual evidence, screenshot paths and suggested issues. Follow the steps and compare the private screenshots and trace before treating any issue as a defect.

A successful mission run means the observation was collected. The model's reached, blocked and uncertain verdicts are informational. Setup, provider or report errors can fail the command. The full exploration run continues with the remaining missions. Keep the entire ignored `.e2e/` directory private.

### Continuous browser testing

**Actions → Browser journeys** uses Node 26 and the same isolated runner. CI and Flow review remain separate. A failed deterministic journey fails its job. A blocked or uncertain AI verdict is a usability observation. Missing credentials, broken setup, absent reports and failed model calls fail the observation job.

| Trigger (UTC) | Coverage |
| --- | --- |
| Every pull request | `npm run e2e -- critical` runs Chromium OAuth and session restoration, cloud recovery, publishing, exports, portable backup, editing and templates. No model login. |
| Daily 02:17 | `npm run e2e -- nightly` runs OAuth, all eight journeys, 12 browser/viewport targets and nine touch cases. Four more jobs check the localized Chromium editor. |
| Sunday 04:43 | Six live missions per language (24 total), Chromium, at most two jobs at once. Action replay is off. |
| Coolify ready comment created or edited | English guest keyboard mission against the matching PR preview. |
| Run workflow on main | Choose one row below. Other combinations fail validation. |

| Scenario | Persona | Browser | Language |
| --- | --- | --- | --- |
| editor | guest | chromium, firefox, webkit | en, es, fr, pt-br |
| cloud | free (also verifies cross-account isolation) | chromium | en |
| explore | first, photographer, illustrator, teacher, returning, keyboard | chromium, firefox, webkit | en, es, fr, pt-br |
| preview | keyboard, plus the open PR number | chromium | en, es, fr, pt-br |

The editor check uses desktop. Missions retain their individual viewport profiles. To reproduce a localized check, run `FANZINES_LOCALE=fr FANZINES_ENGINE=webkit npm run e2e -- editor`. Replace editor with a mission name for local ChatGPT exploration.

#### Activation and troubleshooting

1. Keep the existing read-only `ADONISJS_PLUS_TOKEN` available for npm installation. Fork and Dependabot runs without registry access will fail at install. After reviewing external changes, a maintainer can run them on a trusted same-repository branch. Never give a fork secrets or execute its code with `pull_request_target`.
2. AI journeys share Flow review’s existing `OPENAI_API_KEY` repository secret, billing and rate limits. The key needs Responses write access for `gpt-6-luna`. Only the AI execution step on `main` receives it as `E2E_OPENAI_API_KEY`, the runner’s environment variable. No second secret is required. PR and nightly journeys run without it. Keep ChatGPT subscription credentials local.
3. For encrypted visual evidence, generate an age identity offline with `age-keygen -o journeys.key` outside the repository. Set the Actions variable `E2E_AGE_RECIPIENT` to its public recipient. Keep the private key with authorized reviewers only. Without a recipient visual uploads are disabled.
4. Enable Actions and Coolify PR previews with the URL template below. Install the workflow on main and rebuild a trusted PR with the Dockerfile and Coolify's full `SOURCE_COMMIT` build value. Pass it as a non-secret build argument to invalidate the Docker cache even for identical trees, or force a fresh build if a cached secret mount leaves an old SHA. The preview must serve HTTP 200 on `/health` and the exact head SHA on `/preview-revision.txt`. A missing marker, stale build or redirect fails closed.

Coolify updates a comment from `personal-krthr[bot]` (ID 226500372). The signal must identify this application and the exact expected link. The job checks the open, owner-authored, same-repository PR targeting main via GitHub at planning and immediately before the mission. The summary records the PR number and SHA. It derives the HTTPS host from the number, uses the default branch harness, and checks health and revision before and after the mission. Only editor and asset GETs are allowed. The guest uses synthetic data and a restricted key list. No Emulate, login, checkout, preview code checkout or browser cookies are required. If the bot changes or a comment is missed, use **Run workflow → preview** on main with the number after the deployment is ready. This repeats the same PR and deployment checks. Never supply an arbitrary URL. Confirm Chromium sandbox support on the runner if startup fails.

Check the job summary, then download the three-day artifact. Treat public repository artifacts as public. Only allowlisted stage, server severity and error markers, step types, timings, counts and verdicts are published in plaintext. Estimated USD comes from e2e model steps. Missing estimates are unavailable, distinct from zero. Model token caching is independent of action replay. Inspect billing in the API project for actual charges. A failed step may have partial usage. Check `server.log` for the last startup stage and `trace.json` for the failed target. Reproduce locally for full private diagnostics.

Only isolated guest screenshots marked complete and scripted guest WebM recordings are eligible for encryption. Recordings lack pixel masking, so AI recordings, all preview media, authenticated evidence, raw logs, traces, model prose, downloads and browser state stay out of artifacts. Decrypt a selected file with `age -d -i journeys.key -o frame.png editor-1.png.age`. Review suspected friction with a synthetic local rerun before filing a defect.

## Project Structure

```text
.
├── app/
│   ├── abilities/          # Bouncer abilities
│   ├── controllers/        # HTTP & Inertia controllers (sessions, accounts, social auth)
│   ├── exceptions/         # Global exception handler
│   ├── middleware/         # Auth, guest, locale detection, Inertia, Bouncer middleware
│   ├── models/             # Lucid models (User, Role)
│   ├── transformers/       # Data transformers for Inertia props
│   └── values/             # Domain constants (locales, roles, social providers)
├── config/                 # AdonisJS package configs (auth, ally, database, drive, inertia, i18n, vite)
├── database/
│   ├── factories/          # Model factories for tests
│   ├── migrations/         # Lucid schema migrations
│   ├── seeders/            # Database seeders (admin role & permissions)
│   └── schema.ts           # Auto-generated Lucid schema classes
├── inertia/
│   ├── components/         # Vue components (ui/, zine/, auth/, legal/)
│   ├── composables/        # Editor state, drag/drop, image import, PDF export, i18n, analytics
│   ├── css/                # Global styling
│   ├── i18n/               # Client-side ICU message formatter
│   ├── layouts/            # Shared Inertia layouts
│   ├── pages/              # Routed Inertia pages (home, editor, auth/*, legal/*, errors/*)
│   ├── tests/              # Unit tests for editor geometry, shapes, layouts, and i18n
│   ├── types/              # TypeScript types for zine elements and pages
│   └── utils/              # Imposition math, Konva rendering, page layouts, PDF export
├── public/                 # Static assets, localized images, sitemap, robots.txt
├── resources/
│   ├── lang/               # Translation catalogs (es/, en/, fr/, pt-br/)
│   └── views/              # Root Edge layout for Inertia
├── start/                  # Routes, middleware kernel, env validation, permissions
├── tests/
│   ├── browser/            # Playwright browser tests
│   ├── functional/         # Functional backend tests
│   └── helpers/            # Test helpers (e.g. fake Google OAuth)
├── scripts/docker-start.sh # Database check, migrations and HTTP startup
└── Dockerfile              # Coolify production and PR preview image
```

## How the Editor & Imposition Work

An 8-page single-sheet zine is laid out on one landscape A4 sheet (`297 × 210 mm`), divided into 8 panels (`74.25 × 105 mm` each). Inside [`inertia/utils/zine_layout.ts`](inertia/utils/zine_layout.ts), the editor maps each logical page to its physical sheet slot:

```text
┌─────────┬─────────┬─────────┬─────────┐
│ p6 (↺)  │ p5 (↺)  │ p4 (↺)  │ p3 (↺)  │  ← top row prints upside down (180°)
├─────────┼ ─ ─ ─ ─ ┼ ─ ─ ─ ─ ┼─────────┤  ← cut along the center slit only
│  back   │  front  │   p1    │   p2    │  ← bottom row prints upright (0°)
└─────────┴─────────┴─────────┴─────────┘
```

- **State & units**: Elements live in normalized page units (`PAGE_W = 1000`) inside [`inertia/composables/use_zine_store.ts`](inertia/composables/use_zine_store.ts) and convert to millimeters and typographic points for display and export.
- **Rendering & export**: Pages are edited on a Konva canvas (`inertia/components/zine/page_canvas.vue`) and composed onto a 300 DPI A4 sheet PDF via [`inertia/utils/export_pdf.ts`](inertia/utils/export_pdf.ts).

## Localization (i18n)

Supported locales are declared in [`app/values/locales.ts`](app/values/locales.ts):

- `es` (Spanish, default — served at `/`, with `/es/*` redirecting `301` to `/*`)
- `en` (English — served at `/en/*`)
- `fr` (French — served at `/fr/*`)
- `pt-br` (Brazilian Portuguese — served at `/pt-br/*`)

All UI strings live in `resources/lang/<locale>/*.json`. The unit test in [`inertia/tests/i18n.spec.ts`](inertia/tests/i18n.spec.ts) enforces that every locale has the exact same set of translation keys as `es`.

## Zine image storage

Set `DRIVE_DISK=fs` for local uploads, tests and previews.

New cloud fanzines own their image files. A draft and its retained publication share one charge per image. Uploads reserve space until the editor saves or the reservation expires. Existing shared originals keep their previous charge during the transition.

**Deploying the per-fanzine storage migration** requires a coordinated cutover. Back up SQLite and image storage together. Drain older application instances and stop their pruning jobs before enabling new uploads. The previous release expects every metadata record to have a shared file and cannot protect the new reservations. Use the SQLite version bundled with the locked `better-sqlite3` dependency for the native column change. Once independent uploads begin, fix forward or restore the matching backups. Reverting the migration alone cannot reconstruct shared originals.

For production, set `DRIVE_DISK=r2` and all four `R2_*` variables. Use an HTTPS endpoint and a private bucket with [R2 credentials](https://developers.cloudflare.com/r2/api/tokens/) scoped to **Object Read & Write** on that bucket. Adonis checks access to the draft or published snapshot and issues [Drive signed URLs](https://docs.adonisjs.com/guides/digging-deeper/drive#signed-urls). The editor, library, reader and admin preview load images directly from R2. Page links use the same signature within each five-minute window, so repeat visits can reuse the browser’s private cache. They expire 10–15 minutes after issue. Anyone holding a link can read the image until expiry, even after unpublishing or moderation. Keep signed URLs out of logs, analytics and saved documents.

Stable image paths remain available for social cards, older clients and retries after a link expires. Adonis checks access again and redirects to an R2 URL valid for one minute. Keep these redirects and pages containing signed URLs out of shared caches. Only the local filesystem disk streams images through Adonis.

Before rollout, allow browser reads from the exact production origin in the [R2 bucket CORS policy](https://developers.cloudflare.com/r2/buckets/cors/). Merge this rule with any existing rules in the dashboard.

```json
[
  {
    "AllowedOrigins": ["https://fanzines.app"],
    "AllowedMethods": ["GET"]
  }
]
```

With a cold browser cache, open a saved draft and a published zine. Verify that image downloads come from the R2 S3 endpoint and that the exported PDF and editable backup include the images. Check for `Cache-Control: private, max-age=300` on direct image responses and confirm a repeat visit within the same five-minute window reuses cached images. Canvas rendering and export require working CORS even when a link is refreshed.

Changing disks does not copy files. Keep the original upload volume for rollback. Once R2 has accepted writes, pause writes and pruning and reconcile the volume with the current database and R2 before switching back to `fs`.

## Coolify deployments

Use the **Dockerfile** build pack with base directory `/`, file `/Dockerfile` and internal port `3333`. Leave host port mappings and fixed container names empty. Route both HTTPS domains to the app and redirect www to `https://fanzines.app`.

- Enable Docker BuildKit secrets and make the source commit available during build. Let Coolify supply `SOURCE_COMMIT` automatically. Set `ADONISJS_PLUS_TOKEN` for builds only, including previews. See the source map settings above. Keep application credentials runtime-only.
- Set `APP_KEY` to the existing signing key for each environment. Configure Google OAuth in both environments. Production uses `APP_ENV=production` and `APP_URL=https://fanzines.app`.
- Use the preview URL template `fanzines-pr-{{pr_id}}.fanzines.app` and `APP_URL=$COOLIFY_URL` with interpolation enabled. Each preview needs a single URL.
- Reuse the exact existing volume names from Coolify. They end in `_sqlite-data` at `/data` and `_storage-data` at `/storage`. Enable the PR suffix on both. Only register the two base volumes. Coolify appends `-pr-<number>` for each preview.
- Production uses `DRIVE_DISK=r2`, the R2 credentials and `REQUIRE_EXISTING_DB=true`. By default startup stops if `/data/db.sqlite3` is missing or empty. Only `false` or `0` allows a fresh database. Previews use `DRIVE_DISK=fs` and `REQUIRE_EXISTING_DB=false` so they can initialize their own databases. The production storage volume remains available for rollback.

The [startup script](scripts/docker-start.sh) runs migrations before listening and passes termination signals directly to Node. The image probes `/health` every five seconds. Leave the dashboard health check disabled to use the image check. Keep one replica on the same host and make migrations compatible with the previous release during rolling updates. Check the deployment log for a healthy replacement before the old container stops. If startup fails, check the volume names and database path before retrying.

## Contributing

Contributions — including translations, bug fixes, editor improvements, tests, and documentation — are welcome! Read [`CONTRIBUTING.md`](CONTRIBUTING.md) for development guidelines, testing instructions, and PR conventions.

Please also review our [`CODE_OF_CONDUCT.md`](CODE_OF_CONDUCT.md) and [`SECURITY.md`](SECURITY.md).

## Credits

Created and maintained by [Wilson Tovar](https://krthr.co).
