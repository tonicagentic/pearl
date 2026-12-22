# Pearl PRD

> Source-of-truth product requirements document grounded in Pearl's implementation across Web (`app/`), Mobile (`mobile/`), and the `eve` agent runtime (`agent/`).

## 0) TL;DR
- **Problem:** Self-directed individuals juggle too many disconnected tools (chat, email, calendars, docs, wikis, task managers, spreadsheets, personal finances, dev tools) and lose momentum between thinking, organizing, and finishing.
- **Who it’s for (ICP):** A self-directed individual — creator/designer/builder, independent operator, household/family admin — who wants one calm, trustworthy home base for thinking clearly, making real work, and keeping life and business organized.
- **Proposed solution:** A chat-first personal workspace on **web and iOS** powered by the `eve` durable agent runtime that combines:
  1. **Thinking & writing partner** with quiet, grounded tone, multimodal analysis (images, PDFs, web), collaborative file/document co-editing (`FileCanvas`, Markdown editor), and live voice (`LiveVoiceOrb`).
  2. **Durable personal knowledge & execution** across **Projects**, **Goals**, **Tasks (open loops)**, **Library** (documents, files, quotes), **Encrypted Wiki** (procedures/runbooks with revision history), **Memory** (facts/preferences), and **Concept Schemas**.
  3. **Focused Specialists, Custom Agents & Automations** — built-in specialists (`Coder`, `Researcher`, `List Builder`, `Updates`, `Designer`, `Mail`), user-configured Custom Agents, and scheduled/triggered **Automations** with push notifications.
  4. **Life & Money Admin** — Plaid-backed **Pearl Finances** (accounts, transactions, spend summaries, bill detection, reconciliation, entities, homes, vehicles, insurance, and tax document extraction/estimation) plus **Connections** (Gmail, Calendar, Drive, GitHub, Vercel, Expo, Neon, Better Stack, Tempo).
  5. **Trust by default** — explicit human-in-the-loop approvals (`confirm_step`, `ask_question`), Postgres execution ledger (`agent_tool_execution`) preventing double execution, privacy egress controls, activity/audit visibility, full data export, ephemeral chat mode, and an offline-first mobile layer (disk snapshots + durable mutation outbox).
- **Success looks like:** Faster time-to-clarity, fewer dropped open loops, confident shipping of finished writing/design/code, reliable cross-device sync (even on poor connections), and high user trust ("nothing happens behind my back").
- **Out of scope (for v1 GA):** Fully autonomous outbound actions without approval (sending mail, filing taxes, spending money), multi-player real-time collaborative editing (Notion/Figma replacement), and unverified legal/medical/tax advice without disclaimers.

---

## 1) Background & context

### 1.1 Why now
- Modern AI chat is good at one-off answers, but fails as a **home base**: context evaporates between threads, outputs stay trapped in chat bubbles, and real life/admin state (tasks, goals, procedures, money, inbox) lives elsewhere.
- Pearl closes that gap by pairing a durable `eve` agent runtime (with streaming generative UI cards, sandboxes, and approvals) with first-class structured workspaces on both desktop web and mobile.

### 1.2 Current user workflow & pain points
- **Actors:** Primary user (individual / operator / creative); occasionally recipients of drafts, visuals, repos, or briefs.
- **Inputs:** Freeform thoughts & feelings, voice, photos, PDFs, links, Gmail threads, Google/iCloud Calendar, Plaid bank feeds, tax forms, GitHub repos, and existing project files.
- **Outputs:** Structured reflections, cited research briefs, finished writing/Markdown docs, visual assets (`Designer`), code/PRs/previews (`Coder`), inbox triage batches (`Mail`), morning/catch-up briefs (`Updates`), tracked goals/tasks/wiki pages, and reconciled financial/tax summaries.
- **Pain points Pearl solves:**
  - Scattered context across tools and forgotten procedures.
  - Work stalling before completion (unclear next steps, no durable plans or follow-through).
  - Unreliable or sycophantic AI assistants that guess, hallucinate, or act without asking.
  - Sluggish mobile UX that breaks offline or loses drafts mid-edit.

### 1.3 North Star user outcome
> *"I can drop anything on my mind into Pearl on web or iOS — a feeling, a PDF, an inbox pile, a half-formed project, or a financial question — and leave with clarity, a saved artifact or updated plan, and confidence that nothing important will slip and nothing sensitive will leave my control."*

---

## 2) Goals, non-goals, constraints

### 2.1 Goals
- **One trustworthy home base:** Clear separation of durable knowledge — **Identity/Profile** (who you are), **Memory** (preferences & facts), **Wiki** (how your systems work), **Projects & Library** (work artifacts & plans), **Goals & Tasks** (commitments & open loops), and **Finances** (money, assets, tax).
- **Grounded, calm intelligence:** Honest uncertainty, cited research, quiet voice on emotional check-ins, and strict adherence to user writing voice (`writer-preferences`, `house-style`).
- **Safe agency:** Every destructive or external side effect is approval-gated (`always()`/`once()`), replay-safe via the execution ledger, privacy-egress checked, and visible in user-facing Activity logs.
- **Fast, resilient cross-platform UX:** Frame-coalesced streaming on web and iOS, instant cached opens on mobile, optimistic edits with offline sync, and consistent design tokens across light and dark themes.

### 2.2 Non-goals
- Autonomous email sending, purchasing, booking, or tax filing without explicit user confirmation.
- Replacing dedicated pro authoring tools (Figma, full IDE, Excel) — Pearl complements them and exports cleanly.
- Team/enterprise multi-tenant collaboration in v1 (Pearl is single-user personal software first).

### 2.3 Constraints
- **Technical:** Next.js 16 (App Router + Cache Components) + Neon Postgres (`public` + RLS-isolated `finance` schema) + Vercel Blob/Sandbox + `eve` durable agent runtime + Expo React Native (iOS primary, Android supported).
- **Privacy & Security:** Encrypted Wiki storage (`wikiUserKey`), encrypted OAuth/Plaid/finance secrets (`*_enc`), strict privacy egress guardrails (no health/financial/gov IDs sent to web search/browser tools), full data export (`GET /api/account/export`), ephemeral chat mode, and full account cascade deletion (`DELETE /api/account`).
- **Quality & UX:** Calm, understated visual craft; zero silent failures (explicit error/offline/empty states); reliability backed by unit tests + pass@k behavioral evals (`evals/RELIABILITY.md`).

---

## 3) Users & jobs-to-be-done

### 3.1 Primary persona
- **Self-directed individual** balancing creative/technical work, personal projects, household/family logistics, and business/personal finances.
- **Values:** Control, clarity, calm aesthetics, speed, privacy, and zero embarrassment on anything sent externally.

### 3.2 Core JTBD statements
1. **Think clearly:** *"When my head is noisy or I'm working through a complex decision, help me sit with it or sharpen my thinking without lecturing or sycophancy."*
2. **Research & analyze:** *"When I hand you a photo, PDF, link, or question, give me a fast, structured, cited answer I can trust — and tell me what you don't know."*
3. **Make & ship:** *"When I need a finished piece of writing, visual deliverable, lead list, or working code PR, co-edit with me in my voice/standards until it's ready to ship."*
4. **Stay on top of life & work:** *"Keep my projects, goals, open-loop tasks, wiki procedures, inbox, and finances organized so nothing important slips through the cracks."*
5. **Delegate safely:** *"Run recurring briefs, inbox triage, or specialist workflows on my behalf — while asking before taking any irreversible or outbound action."*

---

## 4) Core product surfaces

### 4.1 Chat, Voice & Generative UI
- **Chat thread** (web + mobile) with streaming markdown, inline generative UI cards (`json-render`: `EmailList`, `EmailMessage`, `EmailDraft`, `GoalDefinition`, `GoalList`, `VercelProject`, `DeploymentStatus`, `TaskCard`, charts, tables, diagrams, 3D/SVG previews), follow-up suggestions, ephemeral/temporary chat mode, and per-thread cost/usage inspection (`ThreadCostDrawer`).
- **Multimodal attachments:** Photos, PDFs (with extraction), and files via `read_attachment`.
- **Live Voice** (`LiveVoiceOrb`, `/api/live/token`, `/api/speech`) for spoken sessions.
- **Agent vs Plan mode:** Toggleable `agent` (execute) and `plan` (read-only research + plan files in `/workspace/docs/plans/…`).
- **Interactive File Canvas** (`FileCanvas`) for live co-editing Markdown/code alongside the agent with undo/redo history and autosave.

### 4.2 Workspaces & Durable Knowledge
- **Projects:** Long-lived workspaces with status, dates, labels, icons, instructions, attached chats, project goals, linked tasks, notes, files, links, pins, and progress updates (`add_update`).
- **Goals:** Outcome-oriented tracking (title, status, definition of done, target date, optional project link, activity updates, guided chat setup via `ask_question`).
- **Tasks (Issues / Open Loops):** Smart lists (today, upcoming, inbox, parked/review-date, completed), quick-add, due/review dates, and optimistic offline-first updates on mobile.
- **Library:** Unified repository for Documents (notes with rich Markdown editor + autosave), Project/Chat Files, and saved Quotes.
- **Encrypted Wiki:** Hierarchical personal documentation with user-scoped encryption, revision history + restore, trash/restore, search, and export (`/api/wiki/export`).
- **Memory, Profile & Capabilities:** Unstructured long-term preferences (`Memory`), structured personal facts (`Identity`, `Plan`, `Shop`), `Capabilities` (what you sell), and `Concept Schemas` (versioned definitions).

### 4.3 Specialists, Custom Agents & Automations
- **Built-in Specialists:** Dedicated multi-session specialists with scoped connections and instructions:
  - `Coder` (Vercel Sandbox, GitHub PRs, Vercel deploys, Expo/EAS, Neon, Better Stack)
  - `Researcher` (cited open-web research & synthesis)
  - `List Builder` (ICP prospecting, scored company lists, market discovery)
  - `Updates` (catch-me-up briefs across news, mail, calendar, finances, X)
  - `Designer` (visual assets, product shots, vector/SVG marks, print PDFs)
  - `Mail` (multi-account Gmail triage, batch archiving, rules, draft replies)
- **Custom Agents & Agent Directory:** User-created agents with custom instructions, memories, skills, routines, and scoped integrations; template directory for installing prebuilt agents; `Connected Agents` registry.
- **Automations:** Scheduled/triggered background runs managed in UI or chat (`create_pearl_automation`, enable/disable, edit) with push notifications (`send_notification` / Expo Push).
- **Computer Use & Workbench:** On-demand sandboxed browser (`browser`) and desktop (`desktop`) environments, plus Workbench pins for live dev/simulator previews, env/DB/domain inspection.

### 4.4 Pearl Finances (Money & Tax)
- **Banking & Cashflow:** Plaid bank connections + webhooks, accounts, transactions with classification & dedupe, transfer pairing, recurring bill detection & suggestions, spend summaries & Sankey charts, account reconciliation, and bank rules.
- **Wealth & Life Admin:** Entities (Individual/LLC/S-Corp/etc. with ownership stakes), Homes, Vehicles, Insurance/Health plans, Lifestyle, Trips, Money Goals, Income Statement, and Balance Sheet.
- **Tax Workspace:** Tax years, filer profiles, tax document upload + line-item extraction/review/commit, business expense review, capital gains, federal + state (CO, NY) tax estimation, and form bindings.

### 4.5 Connections, Trust, Billing & Platform Infrastructure
- **Connections / Plugins:** Scoped OAuth via Vercel Connect (Gmail, Google Drive, Google Calendar, GitHub, Vercel, Expo, Neon, Better Stack, Tempo) + iCloud Calendar (CalDAV) + Plaid.
- **Trust & Data Ownership:** User-facing **Activity & Audit Log** (`/api/activity`), **Full Data Export** (`/api/account/export`), **Ephemeral Chat** mode, and full account deletion (`DELETE /api/account`).
- **Auth & Billing:** Better Auth (Email/Password, Sign in with Vercel, Sign in with Apple on iOS, guest-to-account linking), Stripe web billing + Apple IAP mobile billing, usage ledger (`usageEvent`), spend caps, and per-period cost breakdowns.
- **Mobile Offline-First Layer:** Cold-start disk snapshots across all 8 domain hubs, TanStack `onlineManager` integration, durable per-account FIFO mutation outbox with temp IDs, write coalescing, and automatic reconnect replay.

---

## 5) Key End-to-End Flows

### Flow 1 — Capture → Think → Commit
1. User opens Pearl (web or iOS) and speaks/types a messy thought, mood, or idea.
2. Pearl responds calmly (sitting with feelings when appropriate, or sharpening distinctions when thinking).
3. When a concrete commitment or procedure emerges, Pearl proposes the right durable destination (`Goal`, `Task/Issue`, `Project`, `Wiki`, or `Memory`) and saves it cleanly without inventing facts.

### Flow 2 — Multimodal Input → Grounded Analysis → Reusable Artifact
1. User drops a photo, PDF, link, or bank/tax document into chat.
2. Pearl extracts content, answers with source anchors/citations (or flags gaps honestly), and drafts a structured note, project file, or visual/code artifact.
3. User co-edits in `FileCanvas` / `NoteEditor` with debounced autosave and revision safety.

### Flow 3 — Specialist Delegation & Safe Outbound Execution
1. User asks to triage Gmail (`Mail`), ship a PR (`Coder`), build a lead list (`List Builder`), or run a catch-up brief (`Updates`).
2. Pearl delegates to the specialist, surfaces live progress (`TaskCard` / timeline), and pauses at `confirm_step` before any outbound or destructive action.
3. Once approved, the execution ledger guarantees single execution; results render as structured generative UI cards and appear in the Activity log.

---

## 6) Functional & Quality Requirements

### 6.1 Functional Requirements
- **FR-1 (Durable knowledge routing):** Pearl MUST route identity, preferences, procedures, commitments, and work context to their canonical surfaces (`Profile`, `Memory`, `Wiki`, `Goals/Tasks`, `Projects`) and confirm writes transparently.
- **FR-2 (Human-in-the-loop safety):** Every destructive or outbound tool MUST enforce a code-level approval gate (`always()`/`once()`), record execution in `agent_tool_execution`, and block private-data egress to external search/browsing tools.
- **FR-3 (Offline resilience):** Mobile MUST open cached hubs immediately offline, queue supported mutations durably per account, indicate pending sync count, and replay cleanly on reconnect without losing edits or bleeding drafts across routes.
- **FR-4 (Failure transparency):** Every screen MUST render an explicit loading, empty, offline, or retryable error state — never silent empty forms or blank screens.
- **FR-5 (Data ownership & privacy):** Users MUST be able to inspect recent agent actions/runs, export their full workspace archive, run off-the-record ephemeral chats, and delete their account completely.

### 6.2 Quality & Evaluation Bar
- **Tier 1 (Unit & contract tests):** `pnpm test` (root), `cd mobile && npx jest` (36/36 suites), `cd mobile && npx tsc --noEmit` (0 errors), and `node --test tests/mobile-*.test.mjs` MUST stay green on every commit.
- **Tier 2 (Behavioral evals):** `pnpm exec eve eval behavior --strict` using pass@k across paraphrase variants and judge calibration (`≥ 90%` agreement).
- **Performance bar:**
  - Instant cached hub open on mobile (`< 100ms` from local snapshot).
  - Live chat streaming renders incremental deltas at frame cadence (~8–16ms coalescing) with no settle dump.
  - Zero `useFocusEffect` refetch storms on tab/stack transitions.

---

## 7) Product Gaps & Roadmap

### Milestone 1 — Trust, Ownership & Typecheck Hygiene (Completed)
- [x] Document ground-truth PRD (`docs/PRD.md`).
- [x] **Zero TypeScript errors (Web & Mobile):** Fixed all pre-existing `tsc --noEmit` errors in `mobile/` and `pnpm typecheck` errors in web/agent.
- [x] **Activity & Audit Log:** Surfaced agent side-effect executions, approvals, automations, file revisions, wiki edits, and project/goal updates in `/settings/activity` (web + mobile) backed by `GET /api/activity`.
- [x] **Full Data Export:** `GET /api/account/export` producing a downloadable ZIP archive (JSON + Markdown for chats, projects, goals, tasks, notes, decrypted wiki, profile, memory, capabilities, schemas, automations, and activity), wired into Web (`/profile`, `/settings/activity`) and Mobile (`Settings → Account`).
- [x] **Ephemeral Chat Mode:** Toggleable temporary/off-the-record chat (`eveEphemeral`) that skips chat persistence and disables long-term memory writes on Web, Mobile, and the `eve` agent runtime.

### Milestone 2 — Cohesion, Global Retrieval & Proactive Follow-Through
- [x] **Unified Global Search:** Single `Cmd+K` (web) and Universal Search modal (mobile) backed by `GET /api/search` across Chats, Projects, Goals, Tasks, Documents, Encrypted Wiki, and Quotes.
- [x] **Production Hardening:** Pearl web metadata & dynamic OpenGraph card (`app/opengraph-image.tsx`), graceful `error.tsx` / `global-error.tsx` / `not-found.tsx` boundaries with structured error reporting (`lib/observability/report-error.ts`), rate limiting across expensive AI/write endpoints, CI mobile TypeScript gating, Universal Links (`applinks:pearl.diy`), and production ATS stripping (`mobile/app.config.js`).
- [x] **Proactive Due Reminders API:** `GET /api/reminders/due` surfacing overdue/today/upcoming Tasks (`dueDate`/`reviewDate`) and active Goals approaching `targetDate`.
- [ ] **Settings IA Consolidation & Push Digest Wiring:** Reduce legacy unlinked mobile settings stub routes and connect `GET /api/reminders/due` to scheduled Expo Push morning digests.

### Milestone 3 — Last-Mile Polish & Beta Readiness
- [x] **Artifact Export & Share:** One-tap Copy Markdown, `.md` download, and Print/PDF on Web Documents plus native Share on Mobile Notes & Encrypted Wiki pages.
- [x] **Web Offline Resilience & Mobile Settings Caching:** Calm web offline/reconnect connectivity banner (`WebOfflineBanner`), and shared TanStack Query caching across Mobile Settings (`SettingsScreen`, `Usage`, `Memory`, `Capabilities`, `Billing`, `Agents`, and `DrawerPanel`).
- [x] **Activation-Led Onboarding:** Animated signed-out welcome, optional post-sign-in focus selection, cross-device completion state, and personalized editable starter prompts on web and mobile.
- [ ] **Expanded Evals:** Add Maestro and behavioral eval coverage across Wiki, Automations, and Custom Agents.
