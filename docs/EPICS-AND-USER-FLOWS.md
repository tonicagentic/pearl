# Pearl — Epics & User Flows Map

> Living functional inventory of every epic and user flow in Pearl across **Web (`app/`)**, **Mobile (`mobile/app/`)**, **APIs (`app/api/`)**, and the **`eve` Agent (`agent/`)**.
>
> **Status legend:** `[x]` Implemented · `[~]` Partial / parity gap · `[ ]` Planned (see Hark Parity roadmap)

---

## Quick Epic Index

| # | Epic | Web | Mobile | Agent Tools | Status |
|---|---|---|---|---|---|
| E1 | Auth, Onboarding & Billing | `app/sign-in`, `/billing`, `/pricing`, `/reset-password`, first-run gate | `mobile/app/sign-in/`, `/onboarding`, `settings/billing` | Spend ledger, trial & cap guards | `[x]` Core + activation-led onboarding |
| E2 | Core Chat, Streaming, Voice & Ephemeral Mode | `app/page.tsx`, `/chat/[id]` | `mobile/app/(drawer)/(home)/`, `/chat` | `eve` runtime, `/api/chat/quick`, `/api/live/token`, `/api/speech` | `[x]` Implemented |
| E3 | Human-in-the-Loop Approvals, Activity & Trust | `/settings/activity`, `/profile`, `/api/account/export` | `settings/activity`, `settings/account` | `confirm_step`, `ask_question`, execution ledger | `[x]` Implemented |
| E4 | Goals, Tasks (Open Loops) & Reminders | `/goals`, `/tasks`, `/api/reminders/due` | `(drawer)/goals/`, `(drawer)/tasks/` | `create_goal`, `update_goal`, `list_goals`, `create_issue`, `resolve_issue`, `list_issues`, `add_update` | `[x]` Implemented |
| E5 | Projects & Workspaces | `/projects`, `/projects/[id]` | `(drawer)/projects/`, `projects/[id]/` | `create_project`, `update_project`, `list_projects`, `read_project_file`, `write_project_file`, `list_project_files` | `[x]` Implemented |
| E6 | Library, File Canvas & Encrypted Wiki | `/library`, `/library/notes/[id]`, `/library/files`, `/wiki`, `/wiki/[pageId]` | `(drawer)/library/`, `(drawer)/notes/`, `(drawer)/wiki/` | `write_file`, `edit_file`, `list_wiki_pages`, `read_wiki_page`, `write_wiki_page`, `search_wiki`, `delete_wiki_page` | `[x]` Implemented |
| E7 | Unified Global Search | `Cmd+K` (`GlobalSearchDialog`) | `mobile/app/chat-search.tsx` | `GET /api/search` (7 surfaces) | `[x]` Implemented |
| E8 | Specialists, Custom Agents & Automations | `/agents`, `/agents/specialists/[slug]`, `/agents/directory/[slug]`, `/automations`, `/settings/agents` | `(drawer)/agents/`, `(drawer)/agent-directory/`, `(drawer)/automations/`, `settings/connected-agents` | 6 specialists + `create/update/delete/set_enabled_pearl_automation` + `send_notification` | `[x]` Implemented |
| E9 | Memory, Identity, Capabilities & Instructions | `/profile`, `/settings/identity`, `/settings/capabilities`, `/wiki` | `settings/memory`, `settings/identity`, `settings/capabilities`, `(drawer)/wiki` | `add_agent_memory`, `remove_agent_memory`, `get_profile`, `save_capability`, `list_capabilities`, `archive_capability`, Wiki tools, `schemas` | `[x]` Reusable instructions live in Wiki |
| E10 | Computer Use, Live Browser & Workbench | Computer panel, `/settings/computer`, `/repos`, `/api/workbench/*`, `/api/browser/site-sessions` | `mobile/app/browser.tsx`, `mobile/app/workbench/`, `settings/computer-use` | `browser` (+ site hydrate), `list_saved_browser_sites`, `desktop`, Coder tools | `[x]` Encrypted browser site sessions + Save login UI |
| E11 | Pearl Finances (Money, Life Admin & Tax) | `/finances/*`, `/settings/money/*` | `(drawer)/finances/*`, `settings/money/*` | `list_finance_accounts`, `search_finance_transactions`, `get_spend_summary` | `[~]` Web complete; mobile covers core banking/spend/bills/lifestyle/tax profile |
| E12 | Connections & Integrations | `/settings/connections/*` | `settings/plugins/`, `settings/email`, `settings/calendar` | Gmail, Calendar, Drive, GitHub, Vercel, Expo, Neon, Better Stack, Plaid, Slack, Outlook | `[x]` Catalog + tools for Slack/Outlook (Connect grant when connector env set) |
| E13 | Proactive Feed: Action Cards & `json-render` Panels | `/feed`, `/api/feed` | Home `Feed` tab (Agents moved to More/Drawer) | `schedule_action_card`, `create/update/delete_feed_panel` | `[x]` Implemented |
| E14 | Mobile Offline-First & Platform Reliability | `WebOfflineBanner`, `app/error.tsx`, `app/global-error.tsx`, `app/not-found.tsx` | Disk snapshots (8 hubs), `offline-mutation-queue`, `useAutosaveDocument`, `Observe` | `enforceRateLimit`, `reportAppError` | `[x]` Implemented |

---

## Detailed Epics & User Flows

### E1. Auth, Onboarding & Billing
- **`[x]` Sign in / Sign up (Email + Password, Vercel OAuth, Google, Apple Sign-In on iOS, Guest mode with anonymous-to-user data linking)**
  - Web: Better Auth (`/api/auth/*`), `app/reset-password/page.tsx`, `app/auth/error/page.tsx`
  - Mobile: `mobile/app/sign-in/index.tsx`, `mobile/app/sign-in/email.tsx`, `mobile/app/reset-password.tsx`
  - Backend: `lib/auth.ts`, `lib/auth/link-anonymous-user.ts`, `lib/email/resend.ts`
- **`[x]` Subscription, Trial Cap & Usage Billing**
  - Web: `app/billing/page.tsx`, `app/billing/success/page.tsx`, `app/pricing/page.tsx`, `/api/billing/*`, `/api/usage`
  - Mobile: `mobile/components/settings/billing-screen.tsx` (Apple StoreKit IAP + spend caps), `usage-screen.tsx`, `billing-gate-screen.tsx`
- **`[x]` Activation-Led First-Run Onboarding**
  - Web: `components/onboarding/first-run-flow.tsx` + `FirstRunGate` in chat shell
  - Mobile: `mobile/app/onboarding.tsx` + `mobile/components/onboarding/onboarding-screen.tsx` (name → upgrade prompt)
  - Choose or skip focus areas → rank shared starter prompts → prefill an editable first request without auto-sending. Versioned state is persisted server-side across devices.

---

### E2. Core Chat, Streaming, Voice & Ephemeral Mode
- **`[x]` Quick Chat & Durable Streaming Thread**
  - Web: `app/page.tsx`, `app/(chat)/chat/[id]/page.tsx`, `/api/chats/*`, `/api/chat/quick`
  - Mobile: `mobile/app/(drawer)/(home)/index.tsx` (`MailHomeScreen` + embedded `ChatScreen`), `mobile/app/(drawer)/(home)/chat.tsx`
  - Streaming: Frame-coalesced live deltas (`lib/chat/live-reply-text.ts`, `lib/streaming-text-reveal.ts`), `react-native-marked` live tail rendering, kept mounted across Home tab switches.
- **`[x]` Multimodal Input & Generative UI Cards**
  - Photos, camera, PDFs, files (`read_attachment`), inline `json-render` cards (`lib/json-render/`, `mobile/components/json-render/`), `render_design`, `generate_image`, `generate_svg`, `get_weather`.
- **`[x]` Live Voice & Pronunciation Speech**
  - Endpoints: `/api/live/token` (rate-limited), `/api/speech` (rate-limited)
  - Mobile: `mobile/components/live/live-session.tsx` (`LiveVoiceOrb`), spoken-turn persistence into eve history.
- **`[x]` Ephemeral / Temporary Chat Mode**
  - Off-the-record chat toggle (`eveEphemeral`) skipping DB chat persistence and disabling memory writes across Web, Mobile (`HomeNewChatWelcome` pill), and `eve` runtime.
- **`[x]` Per-Thread Cost & Trace Inspection**
  - Mobile: `ThreadCostDrawer` (reads live `store.snapshot.events` offline in 0ms with network fallback).
- **`[x]` Agent vs Plan Mode & Project Mentions**
  - Toggleable execution (`agent`) vs read-only planning (`plan`), `@project` mentions, and attaching/detaching threads to Projects.

---

### E3. Human-in-the-Loop Approvals, Activity & Trust
- **`[x]` Explicit Approval Gates & Execution Ledger**
  - Agent tools: `confirm_step`, `ask_question`, `agent_tool_execution` idempotency ledger preventing double execution, privacy egress guardrails.
- **`[x]` User-Facing Activity & Audit Log**
  - API: `GET /api/activity` (rate-limited, category-filtered)
  - Web: `app/(chat)/settings/activity/page.tsx`
  - Mobile: `mobile/app/settings/activity.tsx` (`mobile/components/settings/activity-screen.tsx`)
- **`[x]` Full Workspace Data Export (ZIP)**
  - API: `GET /api/account/export` (JSON + Markdown for chats, projects, goals, tasks, notes, decrypted wiki, profile, memory, capabilities, schemas, automations, activity)
  - Web: `/profile`, `/settings/activity`
  - Mobile: `Settings → Account`
- **`[x]` Full Account Cascade Deletion**
  - API: `DELETE /api/account` (`lib/account/delete-account.ts`)

---

### E4. Goals, Tasks (Open Loops) & Proactive Reminders
- **`[x]` Goals Hub & Detail (Primary Mobile Tab)**
  - Web: `app/(chat)/goals/page.tsx`, `app/(chat)/goals/[id]/page.tsx`
  - Mobile: Home `Goals` tab (`GoalsHubBody`), `(drawer)/goals/index.tsx`, `(drawer)/goals/[id].tsx`, goal-scoped notes & tasks
  - Agent tools: `create_goal`, `update_goal`, `list_goals`, `add_update`
- **`[x]` Tasks / Open Loops with Smart Lists**
  - Smart buckets (`today`, `upcoming`, `inbox`, `review`, `completed`), due dates & review dates, optimistic offline mutations on mobile.
  - Web: `app/(chat)/tasks/page.tsx`, `app/(chat)/tasks/[id]/page.tsx`
  - Mobile: `(drawer)/tasks/index.tsx`, `(drawer)/tasks/list/[bucket].tsx`, `(drawer)/tasks/[id].tsx`
  - Agent tools: `create_issue`, `resolve_issue`, `list_issues`
- **`[x]` Proactive Due Reminders API**
  - API: `GET /api/reminders/due` (`lib/reminders/due-reminders.ts`) classifying `overdue`, `today`, and `upcoming` Tasks (`dueDate`/`reviewDate`) and active Goals approaching `targetDate`.

---

### E5. Projects & Workspaces
- **`[x]` Project Hubs, Instructions, Files, Links, Pins, Goals, Tasks & Updates**
  - Web: `app/(chat)/projects/page.tsx`, `app/(chat)/projects/[id]/page.tsx`, `/api/projects/*`
  - Mobile: `(drawer)/projects/index.tsx`, `(drawer)/projects/[id]/index.tsx`, nested notes/files/tasks routes
  - Agent tools: `create_project`, `update_project`, `list_projects`, `read_project_file`, `write_project_file`, `list_project_files`

---

### E6. Library, File Canvas & Encrypted Wiki
- **`[x]` Library (Documents, Files & Saved Quotes)**
  - Web: `app/(chat)/library/page.tsx`, `app/(chat)/library/notes/[id]/page.tsx` (with Copy Markdown, `.md` download, Print/PDF), `app/(chat)/library/files/page.tsx`
  - Mobile: `(drawer)/library/index.tsx`, `(drawer)/library/file.tsx`, `(drawer)/notes/[id].tsx` (rich Markdown editor + autosave + native Share)
- **`[x]` Collaborative File Canvas**
  - Live co-editing of workspace files alongside the agent (`write_file`, `edit_file`, `list_artifacts`, `restore_artifact`).
  - Mobile: `mobile/components/chat/file-canvas.tsx`
- **`[x]` User-Encrypted Wiki with Revisions, Trash & Export**
  - Web: `app/(chat)/wiki/page.tsx`, `app/(chat)/wiki/[pageId]/page.tsx`, `/api/wiki/*` (search, revisions, restore, move, trash, ZIP export)
  - Mobile: `(drawer)/wiki/index.tsx`, `(drawer)/wiki/[id].tsx` (autosave, revision history + restore, native Share, reusable Pearl instructions)
  - Agent tools: `list_wiki_pages`, `read_wiki_page`, `write_wiki_page`, `search_wiki`, `delete_wiki_page`

---

### E7. Unified Global Search
- **`[x]` Cross-Workspace Search (7 Surfaces)**
  - Backend: `GET /api/search` (`lib/search/global-search.ts`, rate-limited) searching Chats, Projects, Goals, Tasks, Documents, Encrypted Wiki, and Quotes in parallel.
  - Web: `Cmd+K` / `Ctrl+K` (`components/search/global-search-dialog.tsx`) + Sidebar `Search` trigger + quick-jump shortcuts.
  - Mobile: `mobile/app/chat-search.tsx` (`mobile/src/search-client.ts`) launched from Drawer header search bar.

---

### E8. Specialists, Custom Agents & Automations
- **`[x]` Built-in Specialists (`Coder`, `Researcher`, `List Builder`, `Updates`, `Designer`, `Mail`)**
  - Web: `app/(chat)/agents/page.tsx`, `app/(chat)/agents/specialists/[slug]/page.tsx`, `app/(chat)/agents/directory/[slug]/page.tsx`
  - Mobile: `(drawer)/agents/`, `(drawer)/agent-directory/` *(moving from Home tab to More/Drawer when Feed launches in Hark Parity Phase 1)*
- **`[x]` Custom Agents & Connected Agents**
  - Custom agent creation, templates, instructions, mark customization, per-agent memories/skills/routines/integrations; Connected Agents registry (`/settings/agents`, `mobile/app/settings/connected-agents.tsx`).
- **`[x]` Scheduled Automations & Push Notifications**
  - Web: `app/(chat)/automations/page.tsx`
  - Mobile: `(drawer)/automations/index.tsx`, `new.tsx`, `edit.tsx` + Expo Push bridge (`PushNotificationsBridge`)
  - Agent tools: `create_pearl_automation`, `update_pearl_automation`, `delete_pearl_automation`, `set_pearl_automation_enabled`, `send_notification`

---

### E9. Memory, Identity, Capabilities & Instructions
- **`[x]` Long-Term File Memory**
  - Web: `/profile` · Mobile: `settings/memory` (TanStack Query cached)
  - Agent tools: `add_agent_memory`, `remove_agent_memory`
- **`[x]` Identity Profile, Writing Voice & Concept Schemas**
  - Web: `/settings/identity` · Mobile: `settings/identity` (linked from Settings root)
  - Agent tools: `get_profile`, `get_writer_preferences`, `save_writer_preferences`, `lint_against_style`, `schemas`
- **`[x]` Capabilities (Marketable Skills / Products / Services)**
  - Web: `/settings/capabilities` · Mobile: `settings/capabilities` (TanStack Query cached)
  - Agent tools: `save_capability`, `list_capabilities`, `archive_capability`
- **`[x]` Reusable Instructions**
  - Web and Mobile: Wiki instruction pages; legacy `/settings/skills` links redirect to Wiki.
  - Existing custom skills are copied into encrypted Wiki instruction pages while legacy runtime rows remain compatible.
  - New workflows are saved with `write_wiki_page`; consumer-facing registry importing is not exposed.

---

### E10. Computer Use, Live Browser & Workbench
- **`[x]` Live Collaborative Browser & Desktop Sandbox**
  - Web: Computer panel + live viewer takeover · Mobile: `mobile/app/browser.tsx`, `settings/computer-use`
  - Agent tools: `browser` (`lib/browser/session.ts`), `desktop`, `list_saved_browser_sites`
- **`[x]` Workbench & Coder Shipping Flow**
  - Web: `/repos`, `/api/workbench/*`, `/api/watch/vercel`, `/api/watch/eas`
  - Mobile: `mobile/app/workbench/index.tsx`, `mobile/app/workbench/[id].tsx`, `settings/plugins/coder`
- **`[x]` Persistent Encrypted Browser Site Sessions ("Handoff")**
  - `browser_site_session` encrypted Playwright `storageState` vault; hydrate on navigate; Save login session UI (Web Computer chrome + Mobile workspace); `/settings/computer` + Mobile Computer Use Saved site logins.

---

### E11. Pearl Finances (Money, Life Admin & Tax)
- **`[x]` Banking, Plaid Sync, Cashflow, Spend Sankey & Recurring Bills**
  - Web: `/finances`, `/finances/accounts`, `/finances/transactions`, `/finances/categories/[id]`, `/finances/group`, `/finances/connections`, `/api/v1/*`
  - Mobile: `(drawer)/finances/index.tsx`, `accounts.tsx`, `transactions.tsx`, `group.tsx`, `categories/[id].tsx`, `settings/money/bank-feeds`, `settings/money/books`
  - Agent tools: `list_finance_accounts`, `search_finance_transactions`, `get_spend_summary`
- **`[x]` Life Admin & Entities (Entities, Homes, Vehicles, Insurance, Trips)**
  - Web: `/settings/money/*` · Mobile: `settings/money/entities/*`, `homes/*`, `vehicles/*`, `insurance`, `lifestyle`
- **`[~]` Reconciliation & Tax Workspace**
  - Web: `/finances/reconcile`, `/settings/money/tax`, `/api/v1/tax/*` (full document extraction/review/commit & estimation)
  - Mobile: `settings/money/tax`, `settings/money/taxes` (tax profile & summaries; deep doc-line commit & reconciliation currently Web-only)

---

### E12. Connections & Integrations
- **`[x]` OAuth & CalDAV Connectors**
  - Gmail (multi-account triage/draft/send), Google Calendar, iCloud Calendar (CalDAV), Google Drive, Google Sheets, GitHub, Vercel, Expo, Neon, Better Stack, Xero, Tempo, Plaid, Slack, Outlook.
  - Web: `/settings/connections/*` · Mobile: `settings/plugins/*`, `settings/email`, `settings/calendar`
- **`[x]` Everyday Workplace & Mail Additions (Slack + Outlook / Microsoft 365)**
  - Catalog + OAuth scopes + tools: `search_slack_messages`, `summarize_slack_channel`, `search_outlook_mail`, `create_outlook_draft` (Connect grant when `SLACK_CONNECTOR` / `OUTLOOK_CONNECTOR` set).

---

### E13. Proactive Feed: Action Cards & `json-render` Panels
- **`[x]` Feed Tab (Mobile Home tab #2 replacing Agents; Web `/feed`)**
  - Hosts proactive **Action Cards** (one-tap CTAs, paced follow-ups via `schedule_action_card`) generated from reminders, bill suggestions, and agent tools. Agents moved to More + Drawer.
- **`[x]` Prompt-to-Feed Declarative `json-render` Panels + "Reply" Loop**
  - `feed_panel` table + `create_feed_panel` / `update_feed_panel` / `delete_feed_panel` tools; Web + Mobile panel cards with **Reply** to iterate in chat.

---

### E14. Mobile Offline-First & Platform Reliability
- **`[x]` Mobile Offline-First Architecture**
  - Cold-start disk snapshots across 8 hubs, TanStack `onlineManager` sync, per-account durable FIFO `offline-mutation-queue` with write coalescing and reconnect replay, `useAutosaveDocument`, standardized `EmptyState` / `ErrorState` / `OfflineBanner`.
- **`[x]` Mobile Performance & Visual Polish**
  - `useStableHeaderHeight` (zero frame-1 iOS header jump), `HomeMoreView` scrolling, shared `useSecondTick` clock, `ActiveChatActionsContext` split, shared TanStack Query caches across Settings/Agents/Drawer, overlapped ~360ms `BootReveal`.
- **`[x]` Web & CI Production Hardening**
  - Pearl metadata + dynamic `app/opengraph-image.tsx`, `app/error.tsx` / `app/global-error.tsx` / `app/not-found.tsx`, `WebOfflineBanner`, `lib/observability/report-error.ts`, rate limiting on expensive AI/write endpoints, CI mobile `npx tsc --noEmit` gating, Universal Links (`applinks:pearl.diy`), production ATS stripping (`mobile/app.config.js`).

---

## How to Keep This Map Current

When adding or finishing a flow:
1. Flip the item's checkbox (`[ ]` → `[~]` → `[x]`) in both the **Quick Epic Index** and **Detailed Epics & User Flows**.
2. Cite the exact Web route, Mobile route, API endpoint, and Agent tool name so anyone (or any agent) can jump straight to the source of truth.
