# Pearl mobile E2E catalog

Maestro flows on the iOS Simulator that document what the app can do. Folder
names are the product map. Each flow has a `name` and tags so the HTML report
reads as a capability catalog.

## Prerequisites

1. Local Pearl agent running with `PEARL_E2E_HELPERS=1` (never production).
   Example: `PEARL_E2E_HELPERS=1 pnpm dev` from the repo root. Helpers capture
   password-reset tokens and can exhaust the friend-trial soft cap for billing
   gate flows. They return 404 when unset or when `NODE_ENV`/`VERCEL_ENV` is
   production.
2. iOS Simulator with a Pearl **development client** installed
   (`npx expo run:ios` from `mobile/`, `EXPO_PUBLIC_AGENT_URL` pointing at that
   local agent).
3. [Maestro CLI](https://maestro.mobile.dev) on your `PATH`.
4. Billing uses the App Store sandbox, not the local
   [`StoreKit.storekit`](../StoreKit.storekit) catalog. Leave that file off
   the Run scheme — attaching it replaces the sandbox. Run a
   development-signed build (`appleTeamId` on the Pearl target). On the first
   purchase, sign in with a Sandbox Apple Account from App Store Connect; the
   sheet shows `[Environment: Sandbox]`. Manage that account in
   Settings → Developer → Sandbox Apple Account. Products are
   `pearl_monthly`, `pearl_usage_10`, `pearl_usage_25`, and `pearl_usage_50`.
   If those SKUs are missing, the app falls back to `/api/e2e/apple-iap` when
   the local agent has `PEARL_E2E_HELPERS=1`. Do not force-quit the app mid-suite.

## Commands

```bash
# Default: core tags → mobile/e2e-report/index.html
pnpm --dir mobile e2e

# iOS subscribe / cancel / usage credits → mobile/e2e-report/billing.html
pnpm --dir mobile e2e:billing

# Every tag (core + billing + sandbox + llm) → mobile/e2e-report/catalog.html
pnpm --dir mobile e2e:catalog
```

The runner refuses production hosts (`pearl.diy`, …), mints throwaway users, and
captures a password-reset token when helpers are enabled.

## Tags

| Tag | Meaning |
|-----|---------|
| `core` | Deterministic UI and local-account flows (default report) |
| `billing` | StoreKit subscribe, unsubscribe, usage packs |
| `sandbox` | Apple / Google sign-in, OAuth grants, Plaid |
| `llm` | Waits for a settled assistant reply |

## Capability map

### Account (`account/`)

| Flow | Capability |
|------|------------|
| `intro-gate` | Signed-out intro settles; Email / Google / Apple CTAs |
| `sign-up-email` | Email + password sign-up |
| `sign-in-email` | Email sign-in |
| `sign-in-wrong-password` | Wrong password stays on the form |
| `forgot-password` | Forgot password → check-your-inbox |
| `reset-password-complete` | Deep-link reset with captured token |
| `reset-password-expired` | Invalid token → Link expired |
| `change-password` | Account → Change password → re-sign-in |
| `sign-out` | Sign out returns to gate |
| `session-restore` | Kill / relaunch stays signed in |
| `delete-account` | Delete account; email can sign up again |
| `social-buttons` | Gate shows Google + Apple |
| `guest-limit` | Guest limit card (may fail until anonymous sign-in is wired) |
| `apple-sign-in` / `google-sign-in` | `sandbox` complete OAuth (Google button is currently hidden in the app) |

### Workspace

CRUD under `home/`, `chat/`, `projects/`, `tasks/`, `goals/`, `automations/`,
`library/` — create, read, update, delete where the screen has that action.
`finances/` is enabled (`FINANCES_ENABLED`); Banking / Plaid lives under Finances → Connected banks.

### Settings & connections

- `settings/*` — Appearance, Identity, Memory, Capabilities, Models,
  Notifications, money records, Billing trial copy (Chat / Research / Skills /
  Schemas / Design / Visualize / Storage / Calendar rows are hidden for now)
- `connections/` — Plugins list, Connect handoff, Gmail sandbox cycle, Email,
  Google Calendar (Banking / Plaid needs Finances / Settings → Money re-enabled)
- `billing/` — subscribe (gate + settings), unsubscribe, usage $10 / $25 / $50

### Subflows (`subflows/`)

Shared launch, gate wait, sign-up / sign-in, drawer, settings, plugins deep
link, walkthrough dismiss. Not executed as top-level tests.

## Fixture env vars

The runner mints throwaway users and passes Maestro `-e` values including
`E2E_EMAIL`, `E2E_PASSWORD`, `E2E_SIGNUP_*`, `E2E_DELETE_*`, `E2E_GATE_*`,
`E2E_RESET_TOKEN`, and labels like `E2E_PROJECT` / `E2E_TASK`.
