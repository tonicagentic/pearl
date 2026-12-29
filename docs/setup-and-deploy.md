# Setup and Deployment

This guide covers the database-free starter, local development, long-term memory, the production persistence upgrade, Sign in with Vercel, and optional connections.

## Prerequisites

- Node.js 24 or newer
- pnpm through Corepack
- A Vercel account
- Vercel CLI, either installed globally or run with `pnpm dlx`

```bash
corepack enable
pnpm install
pnpm dlx vercel@latest login
```

The commands below use `vercel`. If you do not have a global install, replace `vercel` with `pnpm dlx vercel@latest`.

## One-Click Deploy

The README deploy button creates a working starter without Marketplace products or migrations. It asks for:

```bash
EVE_CHAT_PASSWORD=
```

Use a strong value; 16+ characters are recommended. The app exchanges it for a secure, HTTP-only session cookie. Chats and eve session cursors are stored in the current browser's localStorage, so history does not follow the user to another browser.

The deploy button does not provision storage for long-term memory. The agent runs normally, but memory is disabled on Vercel until you complete [Long-Term Memory](#long-term-memory). That step works in starter mode and does not require the production upgrade.

Starter mode is for one trusted operator. Everyone who knows the password shares
the same eve principal and any user-scoped connection grants. Upgrade to
production mode before giving independent users access.

If `EVE_CHAT_PASSWORD` is absent and the full production environment is not configured, the deployment fails closed and does not allow chat requests.

## Long-Term Memory

`agent/memory/profile.ts` gives the agent a small, model-maintained document of durable facts and preferences per eve principal. In starter mode every password holder shares one document; in production mode each signed-in user has their own. Memory is optional in every mode.

On Vercel the slot stays disabled, and the agent has no memory tools, until a private Blob store is connected. Link the project (see [Local Project Link](#local-project-link)) and run:

```bash
pnpm exec eve integration setup file-memory --yes
```

The command creates or reuses a private Vercel Blob store, connects it to Production, Preview, and Development with OIDC, and pulls the `EVE_MEMORY_BLOB_*` environment variables into `.env.local`. Blob usage may incur charges. Redeploy after running it; environment changes apply to new deployments only. The setup script below runs the same command.

This template enables memory only from the `EVE_MEMORY_BLOB_*` variables. A store you attach manually with the generic `BLOB_*` variables is ignored, so memory never takes over an application's own Blob store. In local development eve keeps memory in process and it resets when the dev server restarts.

## Production Persistence Upgrade

Configure Vercel Blob, Neon, Upstash, and Sign in with Vercel to switch the same codebase into production mode. Production mode uses Vercel identity, per-user long-term memory in private Blob storage, database-backed per-user history, and distributed rate limiting. The setup script automates this path:

```bash
./scripts/setup.sh
# Or: ./scripts/setup.sh --scope <team-slug>
```

Once all production environment variables are present, production mode takes precedence over `EVE_CHAT_PASSWORD`. Run migrations after the first production deployment:

```bash
vercel env run -e production -- pnpm db:migrate
```

## Hosted billing

The hosted production app offers a **$29.99/month** subscription via Stripe Checkout (web/Android) or StoreKit (iOS), including **$10 of usage** per period. Stripe subscribers are invoiced through Metronome onto the same Stripe customer and start with a **$100/month usage spend cap** they can raise in Settings. Any active paid plan can buy the same **$10 / $25 / $50** prepaid credit packs: StoreKit on iOS, Stripe Checkout on web and Android. Packs raise the spend ceiling and do not reset monthly. Apple subscribers can also enable automatic usage billing on the web (Stripe card + Metronome) without leaving Apple as the base subscription. Signed-in users without a subscription use the **free tier** (a configurable **$5/month operator-cost allowance**) with cost-optimized Auto routing and no manual model selection.

Required production env vars (see [.env.example](../.env.example)):

```bash
STRIPE_SECRET_KEY=
STRIPE_PRICE_ID=
STRIPE_USAGE_PRICE_10_ID=
STRIPE_USAGE_PRICE_25_ID=
STRIPE_USAGE_PRICE_50_ID=
STRIPE_WEBHOOK_SECRET=
METRONOME_API_TOKEN=
METRONOME_RATE_CARD_ID=
```

For iOS StoreKit (App Store Connect products + In-App Purchase key):

```bash
APPLE_IAP_SUBSCRIPTION_ID=pearl_monthly
APPLE_IAP_USAGE_PRODUCT_IDS=pearl_usage_10:1000,pearl_usage_25:2500,pearl_usage_50:5000
APPLE_IAP_ISSUER_ID=
APPLE_IAP_KEY_ID=
APPLE_IAP_PRIVATE_KEY=
APPLE_APP_APPLE_ID=6834637706
APPLE_APP_BUNDLE_IDENTIFIER=com.tonicagentic.pearl
```

Point the Stripe webhook at `https://<your-production-host>/api/billing/webhook` for `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `customer.subscription.*`, `invoice.paid`, `invoice.payment_failed`, `charge.dispute.created`, `charge.refunded`, and `radar.early_fraud_warning.created`.

Point App Store Server Notifications V2 at `https://<your-production-host>/api/billing/apple/notifications`.

TestFlight uses sandbox transactions even when pointed at production. To test on `pearl.diy`, set `APPLE_IAP_SANDBOX_USER_IDS` to a comma-separated list of Pearl user IDs (not emails or Apple IDs) in Vercel production and **rebuild** (a 0ms artifact clone is not enough). Store that variable as **Config**, not Secret: Next inlines `process.env.APPLE_IAP_SANDBOX_USER_IDS` at `next build`, and Secret values are omitted from the build environment, which makes every sandbox verify return “TestFlight purchases are not enabled for this Pearl account.” Use accounts with no existing live billing plan. All transactions still require Apple's signature. Test credits cannot transfer to a live plan, and sandbox usage never goes to Metronome. Remove the ID and rebuild to stop granting sandbox access. `APPLE_IAP_ALLOW_SANDBOX=1` is for isolated test deployments only; Vercel production ignores it.

Migration `0082` retires the original billing exemptions. Existing and new accounts follow the same rules. Usage already recorded this UTC month counts toward the trial cap but is not retroactively invoiced.

Self-hosted production installs that should not charge anyone set:

```bash
PEARL_BILLING=off
```

Starter mode, the shared password, and local development never bill.

Keep friend-beta and Apple review emails documented in [TestFlight review account](testflight-review.md). Signed-in users without a subscription get the same capped free plan. The TestFlight reviewer always uses that shared account, never a tester's personal email. `PEARL_TRIAL_ALLOWLIST` does not grant paid access and does not authorize sandbox IAP; App Review purchases against `pearl.diy` require the reviewer’s Pearl user id in `APPLE_IAP_SANDBOX_USER_IDS` (see above) and a production redeploy.

## Local Project Link

Create or select the Vercel project that will run this template:

```bash
vercel link
```

If you are working in a team, pass the team scope:

```bash
vercel link --scope <team-slug>
```

## Production Storage

The setup script provisions the required storage, including the Blob store described in [Long-Term Memory](#long-term-memory). Neon and Upstash Redis are required only for production mode.

Provision Neon:

```bash
vercel integration add neon
```

Provision Upstash Redis:

```bash
vercel integration add upstash
```

Follow the prompts and connect both resources to the linked project.

When Neon is created through the import flow, `DATABASE_URL` is usually marked sensitive and applied to Production and Preview. That is fine for deployed migrations with `vercel env run`. Select Development for the Neon env var only if you want `DATABASE_URL` to be pulled into `.env.local`; selecting Development will make it available to local dev.

Pull local env vars if you are running the app locally:

```bash
vercel env pull .env.local --yes
```

## Better Auth Secret

Generate a production-safe secret:

```bash
openssl rand -base64 32
```

Add it to every Vercel environment:

```bash
printf '%s' "<generated-secret>" | vercel env add BETTER_AUTH_SECRET production preview development
```

Pull the value locally if needed:

```bash
vercel env pull .env.local --yes
```

## Sign in with Vercel

Create a Vercel App / OAuth client in the Vercel dashboard for the account or team that owns the project. Start with the [Sign in with Vercel prerequisites](https://vercel.com/docs/sign-in-with-vercel/getting-started#prerequisites).

Required scopes:

```text
openid
email
profile
```

In the Vercel App dashboard UI, open the app's scopes/permissions settings and toggle all three scopes on. These are Vercel App permissions, not environment variables.

The email scope is mandatory. Without it, Better Auth redirects to:

```text
/auth/error?error=email_not_found
```

Add callback URLs for every origin you will use:

```text
http://localhost:3000/api/auth/callback/vercel
http://localhost:3001/api/auth/callback/vercel
https://<your-project-production-domain>/api/auth/callback/vercel
https://<your-custom-domain>/api/auth/callback/vercel
```

Use the `3001` callback only if you run local dev on port 3001. Add custom-domain callbacks only after you know the domain.

Copy the Vercel App client ID and client secret, then add them:

```bash
printf '%s' "<client-id>" | vercel env add NEXT_PUBLIC_VERCEL_APP_CLIENT_ID production preview development
printf '%s' "<client-secret>" | vercel env add VERCEL_APP_CLIENT_SECRET production preview development
```

Pull the updated values locally:

```bash
vercel env pull .env.local --yes
```

`NEXT_PUBLIC_VERCEL_APP_CLIENT_ID` is intentionally public. `VERCEL_APP_CLIENT_SECRET` and `BETTER_AUTH_SECRET` must stay secret.

You can create the OAuth app from the CLI:

```bash
vercel oauth-apps register \
  --name "eve Chat Template" \
  --slug "eve-chat-template" \
  --redirect-uri "https://<your-project-production-domain>/api/auth/callback/vercel"
```

After using the CLI, verify scopes and the client secret in the Vercel dashboard before relying on sign-in. See the [OAuth Apps CLI docs](https://vercel.com/docs/cli/oauth-apps).

## App URL

The app derives the auth origin in this order:

```text
BETTER_AUTH_URL -> VERCEL_PROJECT_PRODUCTION_URL -> VERCEL_URL -> http://localhost:3000
```

Production primary domain is **`https://pearl.diy`**. Set it explicitly:

```bash
printf '%s' "https://pearl.diy" | vercel env add BETTER_AUTH_URL production preview development
```

Keep `pearl.tonicagentic.com` on the project (trusted origin) during cutover. Mobile production builds use `EXPO_PUBLIC_AGENT_URL=https://pearl.diy` in `mobile/eas.json`.

`VERCEL_PROJECT_PRODUCTION_URL` and `VERCEL_URL` are Vercel system env vars. See [system environment variables](https://vercel.com/docs/environment-variables/system-environment-variables).

## Google and Apple sign-in

Better Auth accepts browser OAuth on web and **native ID tokens** on mobile (`POST /api/auth/sign-in/social`). Register callbacks:

```text
https://pearl.diy/api/auth/callback/google
https://pearl.diy/api/auth/callback/apple
```

### Google Cloud

1. [Google Cloud Console](https://console.cloud.google.com/) → OAuth consent screen → app **Pearl**, authorized domain `pearl.diy`.
2. Credentials → Create OAuth client ID (same project):
   - **Web** — redirect URIs: `https://pearl.diy/api/auth/callback/google`, optional `http://localhost:3000/api/auth/callback/google`.
   - **iOS** — bundle ID `com.tonicagentic.pearl`.
   - **Android** (optional) — package `com.tonicagentic.pearl` + SHA-1.
3. Vercel / `.env.local`:

```bash
GOOGLE_CLIENT_ID=<web-client-id>
GOOGLE_CLIENT_SECRET=<web-secret>
GOOGLE_IOS_CLIENT_ID=<ios-client-id>
GOOGLE_ANDROID_CLIENT_ID=<android-client-id>   # optional
NEXT_PUBLIC_GOOGLE_CLIENT_ID=<web-client-id>  # shows web button
```

4. Mobile EAS / Expo env:

```bash
EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID=<web-client-id>
EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID=<ios-client-id>
```

5. After the iOS client exists, set the Google Sign-In Expo plugin URL scheme in `mobile/app.json` to the **reversed** iOS client ID (e.g. client `123-abc.apps.googleusercontent.com` → scheme `com.googleusercontent.apps.123-abc`), then ship a new native build.

### Apple Developer

1. App ID `com.tonicagentic.pearl` → enable **Sign In with Apple**.
2. Services ID e.g. `com.tonicagentic.pearl.web` → domains `pearl.diy` (+ `pearl.tonicagentic.com` while dual-hosting) → return URL `https://pearl.diy/api/auth/callback/apple` (HTTPS only; no localhost).
3. Keys → Sign In with Apple → download `.p8` once; note Key ID and Team ID.
4. Vercel / `.env.local`:

```bash
APPLE_CLIENT_ID=com.tonicagentic.pearl.web
APPLE_APP_BUNDLE_IDENTIFIER=com.tonicagentic.pearl
APPLE_TEAM_ID=<team-id>
APPLE_KEY_ID=<key-id>
APPLE_PRIVATE_KEY="<pem with \n newlines>"
NEXT_PUBLIC_APPLE_CLIENT_ID=com.tonicagentic.pearl.web
```

5. Mobile already enables `usesAppleSignIn` + `expo-apple-authentication`. Rebuild with EAS **preview** or **production** after env is set (not OTA-only).

## Database Migrations

Vercel runs `pnpm db:migrate` before the build. To run the main Drizzle
migrations manually with production credentials:

```bash
vercel env run -e production -- pnpm db:migrate
```

There is also a package script:

```bash
pnpm db:migrate:production
```

For local development, load `.env.local` before running Drizzle:

```bash
set -a
source .env.local
set +a
pnpm db:migrate
```

For local prototyping only, you can use:

```bash
set -a
source .env.local
set +a
pnpm db:push
```

See the [Vercel env run docs](https://vercel.com/docs/cli/env) for more examples.

## Opt-in diagnostics trace export

Pearl can export per-turn diagnostics traces for self-improvement workflows.
Exports are **off by default** and only run when a signed-in user enables
Diagnostics sharing in Profile settings. Users can also exclude specific chats.

Supported export targets:

- PostHog (`POSTHOG_PROJECT_API_KEY`, optional `POSTHOG_HOST`)
- Braintrust (`BRAINTRUST_API_KEY`, `BRAINTRUST_TRACE_URL`)

If both targets are configured, Pearl exports to both. All exports use hashed
user/chat/turn identifiers (`DIAGNOSTICS_HASH_SALT`) and optional redacted text
previews only when the user explicitly opts into conversation content sharing.

### Production database

Live Pearl data is Neon project `neon-aureolin-feather` (`soft-dew-84355503`), not the empty `pearl-db` project. `pg_stat_statements` is enabled on `neondb` so operators can rank slow queries with Neon MCP (`list_slow_queries`, `inspect_database`, `query_logs`).

### PostHog project setup

1. Create or choose a PostHog project for Pearl diagnostics.
2. Read that project's API token and host.
3. Store values as env vars (never hardcode in source):

```bash
POSTHOG_PROJECT_API_KEY=<project-api-token>
POSTHOG_HOST=<api-host> # e.g. https://app.posthog.com
DIAGNOSTICS_HASH_SALT=<long-random-string>
```

Product analytics, error tracking, masked session replay, request traces, and AI Observability traces use the same Pearl Diagnostics project:

```bash
NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN=<project-api-token>
NEXT_PUBLIC_POSTHOG_HOST=https://us.i.posthog.com
EXPO_PUBLIC_POSTHOG_PROJECT_TOKEN=<project-api-token>
EXPO_PUBLIC_POSTHOG_HOST=https://us.i.posthog.com
```

eve exports agent spans to two PostHog ingest paths on that host:

- Distributed Tracing (APM) receives operational spans with conversation content redacted at `${NEXT_PUBLIC_POSTHOG_HOST}/i/v1/traces`.
- AI Observability receives AI traces at `${NEXT_PUBLIC_POSTHOG_HOST}/i/v0/ai/otel`. It is off by default. Signed-in users can enable **Share AI traces** in their data settings. This is separate from Profile diagnostics sharing and can send model inputs, outputs, and token usage to PostHog. Turning it off stops future exports; it does not delete traces already shared.

The AI exporter checks consent against the account database before sending. Missing identity, missing consent, or unavailable consent storage prevents export. Older eve sessions created with message capture disabled may still export metadata only after opt-in; use a new chat when checking message capture after rollout. Other eve trace destinations continue to redact conversation content. Missing PostHog configuration skips export and leaves the app bootable.

The browser SDK sends through the `/p7k` reverse proxy. `/api/health` is the uptime check. Missing PostHog env leaves the app bootable.

### Infisical -> Vercel sync (production)

Use the sync script to copy tracing secrets from Infisical into Vercel env vars
without writing `.env` files:

```bash
pnpm secrets:sync:tracing:prod
```

Optional overrides:

```bash
node scripts/sync-infisical-to-vercel.mjs \
  --from-env=prod \
  --to-envs=production,preview \
  --keys=POSTHOG_PROJECT_API_KEY,POSTHOG_HOST,DIAGNOSTICS_HASH_SALT \
  --project=<vercel-project-name-or-id>
```

Run with `--dry-run` first to preview key mappings without writing.

### Pearl Finances / Plaid (production)

Spend, balances, and chat finance tools read the **Pearl Finances** ledger
(Plaid → Neon), not Xero. Production checklist:

| Need | Value |
| --- | --- |
| Finance DB | `FINANCE_DATABASE_URL` (Neon `finance_app` RLS role) |
| Token crypto | `ENCRYPTION_KEY` (≥32 chars) |
| Plaid | `PLAID_CLIENT_ID`, `PLAID_SECRET`, `PLAID_ENV=production` |
| Webhook | `PLAID_WEBHOOK_URL=https://<host>/api/v1/plaid/webhook` (or omit to derive from host) |
| Daily sync | `CRON_SECRET` for `Authorization: Bearer` on `/api/cron/finance-daily` (`vercel.json` schedule) |

**Plaid Dashboard:** Production credentials, register the webhook URL, enable
the **Transactions Refresh** add-on (paid). Staging smoke: Link → exchange →
sync → webhook/classify → cron dry-run (`curl -H "Authorization: Bearer $CRON_SECRET" https://<host>/api/cron/finance-daily`).

Production builds first check account ownership, Plaid routes, role separation
and migration history with `scripts/verify-finance-consolidation.mjs`. They
run `node scripts/migrate-finance.mjs` after Drizzle and before `pnpm build`.
Preview and development skip the finance checks and migrations. The runner uses
`FINANCE_DATABASE_ADMIN_URL` or the Neon integration's `DATABASE_URL_UNPOOLED`
or `POSTGRES_URL_NON_POOLING`. The owner URL must target the same database
as `FINANCE_DATABASE_URL`; keep the app on its restricted `finance_app` role.

For a consolidated deployment the main runtime and both finance URLs must
identify the same database and Neon endpoint (direct and pooled forms are
equivalent). Keep `finance_app` distinct: its transaction-local user setting
and RLS require the `pg` transaction in `withUserDb`, not the main HTTP driver.
The main app uses `pearl_main_runtime` with the production-only secret
`PEARL_MAIN_RUNTIME_PASSWORD` and the endpoint from `DATABASE_URL`. The
provider-managed owner connection is used for migrations. Runtime grants cover
`public` and `body` only; Body sets its user ID transaction-locally for RLS.
Preserve default grants for new tables created by the migration owner. Do not
fall back to the owner if the runtime secret is missing.

`scripts/recover-finance-owners.mjs` is a one-time operation, **not** a
deployment step. It requires an approved `PEARL_RECOVERY_EXPECTED` inventory
(`users`, `routes`, `tables` with counts), rolls back unless explicitly
committed, and refuses to reuse an existing role or quarantine. Its private
`finance_quarantine` schema retains typed copies under original IDs. Include
that schema in restricted backups. Do not expose it to either app role,
route its Plaid items, or reassign records without verified identity evidence.
For recovery, rehearse on a private restore first: reconcile schema changes
and conflicts, import explicit columns in parent-first order under verified
ownership, compare counts, amounts and row digests, and verify routing and
RLS before enabling any bank sync.

The finance schema must already be provisioned through `0010`. Add consecutive
`NNNN_description.sql` files under `lib/finance/db/migrations/` starting at
`0011`. Never edit recorded files. The runner locks and applies pending SQL
and its checksums in one transaction in `finance.schema_migrations`. A failure
or changed checksum stops the build. Use backwards-compatible SQL that can
run inside a transaction: a later build failure leaves the old app serving
the upgraded schema. Redeploying skips recorded migrations.

Plaid webhooks and `/api/cron/finance-daily` resolve each item’s owner via the
`plaid_item_index` table (written on link / cleared on remove), then run under
that user’s finance RLS.

#### Consolidating an existing finance database

Use a trusted job with actual deployment secrets, not `vercel env run` when it
reports local fallbacks. Never print URLs or tokens. Run
`node scripts/verify-finance-consolidation.mjs`. It reports whether the
configured endpoints match and performs read-only checks on a shared target.
If already co-located and checks pass, **do not copy**. If endpoints differ,
verify projects, branches, database names and writer roles in the provider
console before treating them as different databases. Stop on mismatched
identities, insufficient capacity, missing backups, or an existing target
`finance` schema. Do not drop or overwrite it.

1. Rehearse on isolated, access-restricted restores of both databases with
   jobs, external callbacks and Plaid disabled. Provision the restricted
   `finance_app` role without ownership or `BYPASSRLS`. Use direct owner
   connections and matching Postgres client versions. With `PGSERVICE`
   entries `finance_source` and `pearl_target` verified for that environment,
   use a protected pipe (`set -o pipefail`):
   `PGSERVICE=finance_source pg_dump -Fc --schema=finance | PGSERVICE=pearl_target pg_restore --no-owner --single-transaction -d service=pearl_target`.
   Preserve grants and migration history. Never replay the original setup SQL.
2. In an isolated job, set `FINANCE_SOURCE_ADMIN_URL` to the source owner,
   `FINANCE_DATABASE_ADMIN_URL` to the target owner, and both runtime URLs to
   the target with their distinct roles. Run the verifier again and require
   `comparedSource: true` and `verified: true`. It checks row digests, per-user
   totals, constraints, grants, RLS, migration history, and Plaid item routing.
   Review failures without logging sensitive data. Confirm the existing
   encryption key remains configured. Measure the window using a realistic
   copy. A synthetic smoke test is also available:
   `PEARL_TEST_FINANCE_PG=1 node --import ./scripts/register-at-alias.mjs --test tests/finance-consolidation.test.ts`.
3. Schedule the production window separately from feature rollout. Take
   restorable backups of both databases. Pause deployments, disable all finance
   writers (web, mobile replay, agent tools, automation, cron and bank imports),
   return retryable responses for webhooks, drain in-flight work and fence the
   old runtime against writes. Repeat the rehearsed transfer and checks against
   the frozen source. Do not expose source-owner credentials to the app.
4. Switch runtime and migration settings together, retire old deployments,
   invalidate finance caches, and smoke-test reads under distinct accounts
   before permitting writes. If checks fail, revert routing to the original
   unchanged source before lifting its fence. Otherwise leave the old database
   read-only. Resume webhooks, sync from existing cursors, then resume other
   writers. Monitor sync failures, queue depth, pool use and query latency.
   After any new writes, **never switch back directly**: freeze again, reconcile
   changes into a separate recovery copy and verify parity first.

For **local** bank linking, set `PLAID_ENV=sandbox` and the **Sandbox** secret
from the Plaid Dashboard Keys page (not the Production secret). Leave
`PLAID_WEBHOOK_URL` unset locally — exchange syncs on link, and Finances →
Connections has a manual Sync. Finances → Connections also exposes **Add
sandbox bank** when `PLAID_ENV=sandbox`.

If local Pearl auth uses Postgres.app while `FINANCE_DATABASE_URL` points at
Neon, apply `lib/finance/db/migrations/0004_drop_user_fks.sql` as the Neon
**owner** once (`DATABASE_URL_UNPOOLED=… node scripts/apply-finance-drop-user-fks.mjs`)
so every signed-in user can create ledger rows (RLS still isolates by
`app.user_id`).

## Run Locally

Start the app:

```bash
pnpm dev
```

Or run it on port 3001:

```bash
PORT=3001 pnpm dev -p 3001
```

Open the matching local URL and make sure the Vercel App contains the same callback URL.

## Optional Vercel Connect Integrations

Slack is optional and is not part of the required deploy button flow. Gmail, Google Calendar, Google Drive, Google Docs, Google Sheets, Google Slides, and Google Contacts share one user-scoped Google Workspace grant: each person connects each Google account once from Settings (web or mobile) or an in-chat Connect card. Google Cloud stays separate because its broad cloud scope should not be bundled into personal Workspace consent. Outlook, GitHub, Vercel, Expo, Neon, Better Stack, Notion, Figma, Sentry, Stripe, PostHog, Brex, Resend, and DocuSign remain optional and user-scoped. Bank linking for Pearl Finances uses Plaid (Finances → Connections). Expo, Neon, and Better Stack are connected from Profile → Coder. Public multi-tenant deploys need Better Auth (`email` / `vercel`), not shared-password mode, for per-user plugins.

Create any connectors you want to use:

```bash
# Slack channel
vercel connect create slack --name eve-chat-template --triggers
vercel connect attach <slack-connector-uid> --triggers --trigger-path /eve/v1/slack --yes

# Google Workspace. Enable Gmail, Calendar, Drive, Docs, Sheets, Slides, and
# People APIs in Google Cloud. Create one Web OAuth client with redirect
# https://connect.vercel.com/callback, then:
#   vercel connect create google --connection-method oauth --name pearl-google-workspace \
#     --data @.secrets/pearl-google-oauth.json
# where the JSON has { "clientId", "clientSecret" }. Set
# GOOGLE_WORKSPACE_CONNECTOR to the returned UID. Pearl requests the union of
# its Gmail, Calendar, Drive, Docs, Sheets, Slides, and Contacts scopes once
# per Google account. Existing GMAIL_CONNECTOR / CALENDAR_CONNECTOR /
# DRIVE_CONNECTOR / SHEETS_CONNECTOR grants remain fallback-only until users
# reconnect through the unified flow.
# For local evals without Google OAuth, set GMAIL_MOCK=1 (see evals/README.md § mail/).
# Never set GMAIL_MOCK in production.

# Google Sheets uses Google's developer-preview MCP with the bearer from the
# shared grant. Enable sheetsmcp.googleapis.com. Override SHEETS_MCP_URL if
# Google moves it. Writes still need approval each call.

# User-scoped GitHub hosted MCP (OAuth bearer accepted by the readonly server;
# do not use the managed GitHub App installation method). A bare
# clientId/clientSecret create does not support user grants — use a create
# payload with userAuthorization + GitHub OAuth discovery:
#   .secrets/pearl-github-connect-create.json → clientId, clientSecret,
#   userAuthorization.enabled, refreshTokens.enabled, defaultResource
#   https://api.githubcopilot.com/mcp/readonly, and serverConfig from
#   https://github.com/login/oauth/.well-known/openid-configuration
# GitHub OAuth App callback: https://connect.vercel.com/callback
vercel connect create https://api.githubcopilot.com/mcp/readonly --name pearl-github \
  --data @.secrets/pearl-github-connect-create.json

# User-scoped Vercel MCP (select None / user OAuth when prompted).
vercel connect create vercel --name vercel

# User-scoped Expo MCP (https://mcp.expo.dev/mcp). OAuth issuer is
# https://mcp.expo.dev, scope mcp:access, redirect
# https://connect.vercel.com/callback. Dynamic client registration is on the
# Expo authorization server. Pearl mounts this connection in every work mode;
# users connect from Profile → Coder → Expo.
vercel connect create https://mcp.expo.dev/mcp --name pearl-expo

# User-scoped Neon MCP (https://mcp.neon.tech/mcp). OAuth scopes read + write.
# Pearl mounts this in every work mode; users connect from Profile → Coder → Neon.
vercel connect create https://mcp.neon.tech/mcp --name pearl-neon

# User-scoped Better Stack MCP (https://mcp.betterstack.com). Managed Connect
# creation may 404 ("Connect is not enabled for this team"); use OAuth DCR + a
# BYO connector instead. Register a public client (auth method none) against
# Better Stack, then create the connector with userAuthorization enabled:
#   curl -sS -X POST https://betterstack.com/oauth/register \
#     -H 'Content-Type: application/json' \
#     -d '{"client_name":"Pearl (Vercel Connect)","redirect_uris":["https://connect.vercel.com/callback"],"grant_types":["authorization_code","refresh_token"],"response_types":["code"],"token_endpoint_auth_method":"none","scope":"read write"}'
# Put clientId + serverConfig (issuer https://betterstack.com, authorize/token/
# register endpoints, scopes read+write) in
# .secrets/pearl-betterstack-connect-create.json with userAuthorization.enabled
# and refreshTokens.enabled, defaultResource https://mcp.betterstack.com.
# Pearl mounts this in every work mode; users connect from Profile → Coder →
# Better Stack.
vercel connect create https://mcp.betterstack.com --name pearl-betterstack \
  --connector-type oauth --data @.secrets/pearl-betterstack-connect-create.json

# PostHog rejects OAuth client names containing "PostHog", including the name
# generated by the managed connector flow. Register a Pearl-branded client at
# https://oauth.posthog.com/oauth/register/ with redirect
# https://connect.vercel.com/callback, grant types authorization_code +
# refresh_token, response type code, application type native, and auth method
# none. PostHog's MCP flow is a public PKCE client; adding a client secret makes
# the authorization-code exchange fail. Put the returned client_id in
# .secrets/pearl-posthog-oauth.json as { "clientId" }, then:
vercel connect create posthog --connection-method mcp --name pearl-public \
  --data @.secrets/pearl-posthog-oauth.json

# Other hosted MCPs (user OAuth; scopes live on the connector).
vercel connect create stripe --name pearl-stripe
vercel connect create notion --name pearl-notion
vercel connect create sentry --name pearl-sentry
vercel connect create brex --name pearl-brex
vercel connect create resend --name pearl-resend
# Resend MCP URL is https://mcp.resend.com/mcp (override with RESEND_MCP_URL).

# Google Cloud REST (same Google Cloud OAuth client as Gmail, redirect
# https://connect.vercel.com/callback). Scope: cloud-platform.read-only.
#   vercel connect create google --connection-method oauth --name pearl-gcp \
#     --data @.secrets/pearl-google-oauth.json
# Set GOOGLE_CLOUD_CONNECTOR to the returned UID.

# Figma REST OAuth (bring your own app). Register at
# https://www.figma.com/developers/apps with redirect
# https://connect.vercel.com/callback. Scopes: file_content:read,
# file_comments:read, current_user:read. Client secret is shown once.
#   vercel connect create figma --connection-method oauth --name pearl-figma \
#     --data @.secrets/pearl-figma-oauth.json
# Set FIGMA_CONNECTOR to the returned UID.
```

Attach each connector to the linked Vercel project if needed:

```bash
vercel connect attach <connector-uid> --yes
```

Set the matching environment variable to each connector UID (never put provider tokens in these variables):

```bash
printf '%s' "<slack-connector-uid>" | vercel env add SLACK_CONNECTOR production preview development
printf '%s' "<google-workspace-connector-uid>" | vercel env add GOOGLE_WORKSPACE_CONNECTOR production preview development
printf '%s' "<connector-uid>" | vercel env add GITHUB_CONNECTOR production preview development
printf '%s' "<connector-uid>" | vercel env add VERCEL_CONNECTOR production preview development
printf '%s' "<connector-uid>" | vercel env add EXPO_CONNECTOR production preview development
printf '%s' "<connector-uid>" | vercel env add NEON_CONNECTOR production preview development
printf '%s' "<connector-uid>" | vercel env add BETTERSTACK_CONNECTOR production preview development
printf '%s' "<connector-uid>" | vercel env add NOTION_CONNECTOR production preview development
printf '%s' "<connector-uid>" | vercel env add STRIPE_CONNECTOR production preview development
printf '%s' "<connector-uid>" | vercel env add SENTRY_CONNECTOR production preview development
printf '%s' "<connector-uid>" | vercel env add POSTHOG_CONNECTOR production preview development
printf '%s' "<connector-uid>" | vercel env add BREX_CONNECTOR production preview development
printf '%s' "<connector-uid>" | vercel env add RESEND_CONNECTOR production preview development
printf '%s' "<connector-uid>" | vercel env add GOOGLE_CLOUD_CONNECTOR production preview development
printf '%s' "<connector-uid>" | vercel env add FIGMA_CONNECTOR production preview development
# Optional Sheets MCP endpoint override:
printf '%s' "https://sheetsmcp.googleapis.com/mcp/v1" | vercel env add SHEETS_MCP_URL production preview development
```

### Parallel for Personal Agents (Vercel AI Gateway + Marketplace)

- General quick-chat `web_search` uses Vercel AI Gateway (`gateway.tools.parallelSearch({ mode: "fast", maxResults: 8 })`) and authenticates with `VERCEL_OIDC_TOKEN` — zero extra API key needed.
- To enable Parallel structured vertical search (`search_shopping`, `search_flights`, `search_places`, `search_hotels`) and proactive Jobs Web Monitors (`/v1/monitors` + `/api/webhooks/parallel`), add the **Parallel** integration from Vercel Marketplace to your Vercel project so `PARALLEL_API_KEY` (and optional `PARALLEL_WEBHOOK_SECRET`) are provisioned, then merge only those lines into `.env.local`.

Refresh local values without overwriting local-only secrets: a full
`vercel env pull .env.local` can erase them, so pull to a temporary file and
merge only the desired lines. Restart local dev or redeploy after changes.

Gmail, Calendar, Drive, Sheets, Outlook, Slack, GitHub, Vercel, Expo, Neon,
Better Stack, Notion, Figma, Sentry, Stripe, PostHog, Brex, Resend, and Google
Cloud stay unavailable until their connector env vars are set and the
connectors are attached. Pearl Finances needs
`FINANCE_DATABASE_URL`, Plaid env, and (in production) webhook + `CRON_SECRET`.

### Pearl email delivery (Resend)

Pearl's own auth, account, billing, lifecycle, support, and product-update
mail uses the Resend SDK and is separate from the optional user-scoped
`RESEND_CONNECTOR` above.

1. Verify `pearl.diy` for sending and receiving in Resend. Publish the exact
   DKIM, SPF, MX, and return-path records shown in the Resend dashboard.
2. Set `RESEND_API_KEY`, `RESEND_FROM_EMAIL="Pearl <noreply@pearl.diy>"`, and
   `RESEND_REPLY_TO_EMAIL=support@pearl.diy`.
3. Use a temporary **full-access** Resend key and run `pnpm email:sync`.
   A production send-only key cannot provision topics, templates, Automations,
   inboxes, or webhooks. The command publishes the four lifecycle templates, creates
   the onboarding and product-update topics, the product-update segment, the
   `user.created` / `onboarding.completed` events, the enabled onboarding
   Automation, the `support@pearl.diy` inbox, and the signed inbound webhook.
4. Copy the resource ids and one-time `RESEND_WEBHOOK_SECRET` printed by the
   command into Vercel production/preview environment variables, then
   redeploy. Replace the temporary provisioning key with a restricted send-only
   key afterward. Rerunning sync is safe; an existing webhook keeps its current
   signing secret.
5. Add the same resource ids as GitHub Actions repository variables and
   `RESEND_API_KEY` as a repository secret for
   `.github/workflows/product-update-draft.yml`.

Preview every fixture locally:

```bash
pnpm email:previews
pnpm dev
# Open http://localhost:3000/dev/email-previews
```

The preview route is unavailable in production. It shows HTML/plain text,
desktop/mobile widths, inbox surroundings, metadata, and direct standalone
renders.

For a real provider check, set a private test mailbox and run:

```bash
RESEND_E2E_INBOX=you@example.com pnpm email:smoke
```

With only a restricted send key, provider acceptance can still be checked
without account reads by using Resend's test domain:

```bash
RESEND_FROM_EMAIL='Pearl <onboarding@resend.dev>' pnpm email:smoke -- --send-only
```

The smoke check verifies the domain, sends password-reset and support
fixtures, emits a lifecycle event, inspects recent Automation runs, and
creates a **non-sending** product-update draft. Confirm in Resend that:

- both transactional messages progress to `delivered`;
- the lifecycle run starts and respects the onboarding topic;
- topic unsubscribe updates only onboarding/product-update preferences;
- mail to `support@pearl.diy` creates one acknowledgement, including after a
  webhook replay;
- the product-update item remains a draft until a person reviews and sends it.

The scheduled GitHub workflow runs on the 1st and 15th at 16:00 UTC. It reads
released sections of `CHANGELOG.md`, never `Unreleased`, and creates a Resend
draft only when a new release exists. Review the draft against the changelog,
check mobile/desktop previews and links, then send it from Resend and merge the
state PR.

### Wiki encryption

Set `WIKI_MASTER_KEY` (32-byte base64 or 64-hex) to enable the personal Wiki.
Pearl wraps a per-user data key with this master key and encrypts page titles
and bodies at rest. Losing the master key makes every wiki unreadable. Keep it
in Vercel env (and `.env.local` for local), separate from `USER_SECRETS_KEY`.

### User secrets / Connected agents

Prefer `USER_SECRETS_KEY` (32-byte base64 or 64-hex) for encrypting bearers for
**Connected agents** (private eve deployments Pearl calls as remote agents).
If unset, Pearl falls back to `ICLOUD_CALDAV_CREDENTIALS_KEY` (legacy). Users add
agents under Settings → Connected agents. On each private deployment, accept that
bearer on the eve channel and set `EVE_CALLBACK_TRUSTED_ORIGINS` to this Pearl
origin.

iCloud Calendar (CalDAV) libraries and DB tables remain in the repo but are not
exposed in product UI or agent tools for now.

### Gmail (REST + Vercel Connect)

Gmail does **not** use Google's MCP server. Pearl calls `gmail.googleapis.com`
with Connect-issued user tokens:

- Pearl root lookup: `get_gmail_mailbox_stats`, `search_gmail_threads`, `get_gmail_thread`,
  `get_gmail_message`, `list_mail_accounts`
- Pearl compose (EmailDraft cards): `create_gmail_draft` (approval every
  call), `send_gmail_message` (approval + execution ledger)
- Mail subagent: labels/drafts list, triage batches (`list_gmail_labels`,
  `list_gmail_drafts`, `apply_mail_batch`, …)

Google Cloud setup:

1. Enable Gmail, Calendar, Drive, Docs, Sheets, Slides, and People APIs.
2. Configure one OAuth consent screen (External / Testing is fine for personal
   use) with the combined scopes in `lib/connections/oauth-scopes.ts`.
3. Create a **Web application** OAuth client with redirect URI
   `https://connect.vercel.com/callback`. No “AI-powered agent” flag needed.
4. Add every Google account as a Test user while the app is in Testing.
5. `vercel connect create google --connection-method oauth --name pearl-google-workspace --data @.secrets/pearl-google-oauth.json`
   then attach and set `GOOGLE_WORKSPACE_CONNECTOR`.

Multiple Google accounts share that connector. Each identity is a separate
Connect grant using `{userId}:google:{accountId}` and works across all seven
Workspace product surfaces.

Until those env vars are set, Settings shows Unavailable for that service and
the agent does not register the connection. Shared-password and local
development principals cannot authorize user-scoped grants; use a personal
Better Auth account (email or Sign in with Vercel).

Web Settings → Plugins and mobile Settings → Plugins list all configured
account connections, plus built-in tools and Tonic Agentic agents. Users can
Connect, Check status, and Disconnect accounts. Connect owns the OAuth
callback and stores the per-user grant; the app never receives provider
tokens. If a chat requires MCP authorization first, use the Connect card in
the chat UI.

See [Deploy Button integrations](https://vercel.com/docs/integrations/deploy-button/integrations) for how storage products are declared in the deploy URL.

## Deploy

Build locally before deploying:

```bash
pnpm build
```

Deploy to production:

```bash
pnpm exec vercel deploy --prod
```

A Git push does not guarantee that the production alias has moved. In particular,
the iOS app calls the deployed `/api/chats/[id]/sync` endpoint to save a pending
message **before** sending a follow-up to eve. If the mobile app supports a newer
sync request than the deployed server, the old route can return `400 Nothing to
sync.` and the draft will remain unsent. After changing that endpoint or the
mobile persistence client, inspect the production alias with
`pnpm exec vercel inspect <production-domain>` and deploy the server if it still
points to an older release. Verify a first message **and** a follow-up on an
authenticated device before declaring the mobile send path healthy. Do not
re-send a turn whose delivery is uncertain.

After changing env vars, storage products, or Connect connectors, redeploy so production uses the newest project configuration.

### Chat rate limits (optional)

Chat send/create throttles are configurable via env vars. Defaults stay
`25` requests per `3600` seconds.

```bash
CHAT_SEND_LIMIT_PER_WINDOW=100
CHAT_SEND_WINDOW_SECONDS=3600
CHAT_CREATE_LIMIT_PER_WINDOW=100
CHAT_CREATE_WINDOW_SECONDS=3600
```

If create values are unset, they inherit send values.

## Troubleshooting

If chat is disabled and says setup is required, check the tooltip. Missing migrations will show as `database migrations`. Run:

```bash
vercel env run -e production -- pnpm db:migrate
```

If sign-in redirects to `/auth/error?error=email_not_found`, enable the email scope in your Vercel App. See [Sign in with Vercel scopes](https://vercel.com/docs/sign-in-with-vercel/scopes-and-permissions).

If sign-in redirects to `/auth/error?error=invalid_scope`, make sure the Vercel App has `openid`, `email`, and `profile` enabled.

If sign-in redirects to an auth error after the OAuth consent screen, confirm that the callback URL exactly matches your browser origin, including port and `/api/auth/callback/vercel`.

If `pnpm db:migrate` says `DATABASE_URL` is missing, either run `vercel env run -e production -- pnpm db:migrate` for production or pull a Development-scoped Neon env var into `.env.local`.

If rate limiting setup is missing, provision Upstash Redis and pull env vars again.

If a user-scoped plugin stays Unavailable, or Connect returns a 409 such as
“A Stripe connector has not been configured.”, confirm the matching
`*_CONNECTOR` env var is set for that environment, the connector is attached
with user authorization, and the deployment has been rebuilt after the env
change. Locally, pull env vars again without overwriting local-only secrets.

## Useful Links

- [Shared account SSO (Pearl + Pearl Money)](shared-account-sso.md)
- [Vercel CLI](https://vercel.com/docs/cli)
- [Vercel env run](https://vercel.com/docs/cli/env)
- [Vercel Marketplace storage](https://vercel.com/docs/storage)
- [Vercel CLI integration commands](https://vercel.com/docs/cli/integration)
- [System environment variables](https://vercel.com/docs/environment-variables/system-environment-variables)
- [Sign in with Vercel prerequisites](https://vercel.com/docs/sign-in-with-vercel/getting-started#prerequisites)
- [Sign in with Vercel scopes](https://vercel.com/docs/sign-in-with-vercel/scopes-and-permissions)
- [Shared account SSO (Pearl + Pearl Money + Pearl Tasks)](shared-account-sso.md)
