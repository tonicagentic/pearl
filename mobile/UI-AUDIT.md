# Mobile UI audit report

Scope: the Expo iOS/Android app at `/Users/alex/Projects/pearl/pearl/mobile` (repo root is the monorepo root).

## Completed — stability, offline-first, & visual system unification (2026-12)

### 1. Hydration, cross-route draft isolation & debounced autosave
- **`src/query-client.tsx`**: Extracted `hydrateDomainQueries` with cancellation and network-wins seeding (`dataUpdatedAt > 0 || data !== undefined`), guarded against persistence echoes while hydrating, and debounced per-account disk snapshot writes (~450ms). Added `queryKeys.goal(id)`.
- **`app/_layout.tsx`**: Removed duplicate `restoreThemePreference` call inside `AuthenticatedLayout`. Mounted `OfflineMutationProvider` inside `QueryProvider`.
- **Route-ID keying & stale-workspace guards**: Keyed inner detail/editor bodies by route ID so drafts, local baselines, and workspaces never bleed across route transitions (`TaskDetailScreen`, `ProjectDetailScreen` + `workspace.project.id` guard, `GoalDetailScreen`, `FileEditorScreen` + keyed `MarkdownRichEditor`, `AutomationEditorScreen` with `hydratedIdRef` guard + loading/error/not-found states, and money detail screens `VehicleDetailScreen`, `HomeDetailScreen`, `EntityDetailScreen`).
- **`components/editors/use-autosave-document.ts`**: Shared generation-guarded debounced autosave hook with follow-up flush (`pendingSaveRef`), `AppState` background/inactive flush, and duplicate-free unmount flush. Adopted in `NoteEditorScreen`, `WikiEditorScreen`, `LibraryArtifactEditor`, and `FileCanvas`.

### 2. Offline-first data layer, durable mutation outbox & snappy rendering
- **Network status + TanStack `onlineManager`**: `NetworkStatusProvider` syncs `onlineManager.setOnline(!offline)` so TanStack Query pauses offline retries and resumes cleanly on reconnect.
- **Expanded disk snapshot cache**: `lib/chat/domain-snapshot-codec.ts`, `src/domain-snapshot-cache.ts`, and `src/query-client.tsx` persist and cold-start hydrate all 8 major domain hubs (`projects`, `goals`, `tasks`, `notes`, `library`, `automations`, `wiki`, `financesAccounts`).
- **Durable per-account offline mutation outbox (`src/offline-mutation-queue.tsx`)**:
  - Persists queued writes under `pearl-domain/<accountKey>/outbox.json`.
  - Generates stable client temp IDs (`temp:<uuid>`) and rewrites dependent queued mutations when server IDs return on replay.
  - Coalesces redundant offline writes (`update+update`, `create+update`, cancels `create+delete`, keeps latest `task:resolve` / `automation:toggle`).
  - Classifies retryable transport/5xx/408/429 failures vs terminal 4xx failures (quarantine + `lastSyncError` + query invalidation).
  - Replays FIFO on reconnect, `AppState` `"active"`, and manual retry tap.
- **Optimistic mutations + offline queueing**: Rolled out across tasks (`use-tasks-actions`, `use-create-task-form`, `task-detail-screen`), automations (`automations-hub-body`), goals (`goals-hub-body`, `goal-detail-screen`), projects (`create-project-modal`, `projects-screen`, `project-detail-screen`), notes & wiki (`note-editor-screen`, `wiki-editor-screen`), finances transactions (`finances-transaction-list`), and profile settings (`identity-screen`, `plan-screen`, `shop-screen`).
- **Snappy rendering**:
  - Replaced unconditional `useFocusEffect` refetch storms with stale-only invalidations / focus throttling (`goals-hub-body`, `projects-hub-body`, `finances-accounts-screen`, `finances-connections-screen`, `finances-reconcile-panel`, `chat-history-content`).
  - Seeded detail views from list caches (`goal-detail-screen`, `project-detail-screen`, `note-editor-screen`) and rendered partial library caches immediately (`library-hub-body`).
  - Memoized dense rows & callbacks (`TaskRow`, `ProjectListRow`, `GoalRow`, `AutomationRow`, `EntityTasksTab`, `finances-transaction-list`, `chat-history-content`) and added `useDeferredValue` for local search filtering.

### 3. Standardized empty, offline & error states
- **`components/ui/empty-state.tsx`**: Supports `variant: "inline" | "hub" | "fullscreen"`, optional `icon`, `title`, `description`, `action`, and `secondaryAction` (backwards-compatible with `text`).
- **`components/ui/error-state.tsx`**: Standardized `variant: "error" | "not-found" | "offline"` with `onRetry`, `retrying`, `onBack`, and `compact`.
- **`components/ui/offline-banner.tsx`**: Promoted to `components/ui` (re-exported by `components/shell/offline-banner.tsx`) showing offline state, queued pending change count, active syncing state, and tappable sync-error retry.
- **`src/require-signed-in.tsx`**: Renders `<LoadingCenter />` instead of `null` while auth restores.
- **Failure modes & offline-empty UX**:
  - Fixed silent error fallbacks in `identity-screen`, `plan-screen`, `shop-screen` (no longer coerce query errors to `emptyForm()`), fixed `finances-plan-panel.tsx` `queryErrorMessage` arity bug, and stopped `agents-hub-body` from coercing query errors to `[]`.
  - Added retry/error states across settings, money, specialists, wiki, and editors, plus `OfflineBanner` + standardized `EmptyState` across all data hubs and search screens.

### 4. Unified visual system & expanded `components/ui/*` kit
- **Semantic tokens (`global.css`)**: Added light & dark `--color-destructive-foreground`, `--color-success`, `--color-warning`, and `--color-scrim`.
- **Expanded primitives**:
  - `Button`: added `destructive`, `ghost`, `sm`, and leading `icon`.
  - `IconButton`: unified icon-only action button (`variant: "ghost" | "muted" | "filled"`, `shape: "rounded" | "circle"`, `size: "sm" | "md" | "lg"`), re-exported from `components/assistant-ui/elements/icon-button.tsx`.
  - `TextField`: added `label`, `error`, `helperText`, `containerClassName`, and proper `multiline` metrics.
  - Added `Badge`, `Card` (`SettingsCard` delegates to `Card`), and `PlatformSheet` (shared iOS `BottomSheet` / Android `Modal` wrapper).
- **Migrations**: Replaced all remaining production React Native `Text` imports with `@/components/ui/text`, migrated 10 duplicated modal/sheet implementations to `PlatformSheet`, migrated raw `TextInput`s & ad-hoc CTA buttons across forms/detail screens, and tokenized remaining chart/tax hex styles.

### 5. UI chrome `StyleSheet` migration & color tokenization
- Migrated UI-chrome `StyleSheet.create` islands and hardcoded hex/rgba fallbacks to uniwind classes and shared semantic tokens across the drawer (`drawer-panel`, `drawer-rows`, `drawer-nav-header`, `drawer-nav-footer`, `drawer-scene`), auth & billing (`sign-in-screen`, `signup-sheet`, `sign-in-for-new-chat-card`, `billing-gate-screen`, `apple-subscription-disclosure`, `app/reset-password.tsx`), tab bar & navigation chrome (`home-tab-bar`, `home-more-view`, `settings-modal-chrome`, `search-dock`, `app/chat-search.tsx`), task/goal chrome (`task-quick-add-card`, `task-magic-plus-fab`, `goals-hub-body`, `matrix-dot-loader`), and intro screens (`about-screen`, `pearl-intro-pager`, `signed-out-video-intro`).
- Preserved Maestro `testID` contracts, native glass/reanimated styles, and MaskedView SVG alpha masks.

### 6. Domain deduplication & tooling health
- Merged duplicate `ProjectTasksTab` and `GoalTasksTab` into `components/entity-detail/entity-tasks-tab.tsx` (`EntityTasksTab`).
- Consolidated `SourceSection` in `components/entity-detail/source-header.tsx` and re-exported in `project-detail/shared.tsx`.
- Fixed Jest `moduleNameMapper` (`^@/lib/(.*)$` -> `<rootDir>/../lib/$1`) in `mobile/package.json` and `mobile/tsconfig.json` (`paths` + `include`), added `eve/client` stub to `jest.setup.ts`, updated `overview-screen.test.tsx` to match the `New chat / Agents / Goals / More` tab bar, and fixed invalid `@expo/ui` `BottomSheet` string percentage `snapPoints` (`{ fraction: 0.6 }` / `{ fraction: 0.65 }`) in `goal-target-timeline`, `project-detail-screen`, and `task-date-field`.

---

## Earlier passes (2026-04)

### Navigation, settings UI kit, data loads & chat screen decomposition
- Shared `src/route-params.ts` (`parseSingleParam`, `parseEntryFrom`), `<Redirect href="/" />` for invalid params, `RequireSignedIn` on drawer leaves, centralized `navigateAfterDrawerClose`.
- Unified settings kit at `components/ui/settings-form.tsx`; deleted `components/settings/native/*`.
- Settings/money/plugin/task-detail migrated to TanStack `useQuery`; `chat-screen.tsx` decomposed into dedicated hooks (~460 lines).
- Library pure helpers extracted into `components/library/library-format.ts`; settings rows standardized on `SettingsRow` & `LoadingCenter`.

## Known remaining loose ends

1. Pre-existing `tsc` errors in untouched native/library files (`attachment-menu-popover.tsx`, `citation.tsx`, `surfaces.tsx`, `thread-composer.aui.tsx`, `sign-in-screen.tsx` navigation event typing, `mail-home-screen.tsx`, `pearl-intro-graphic.tsx`, `markdown-rich-editor.tsx`, `liquid-glass*.tsx`, `workspace-screen.tsx`, `index.ts`, `drawer-nested-back.ts`, `send-feedback.ts`).
2. Pre-existing React Compiler lint warnings/errors (`react-hooks/set-state-in-effect`) in legacy modal/hub effects.
3. Dual detail stacks for goal/project/task/note (`(home)` vs drawer) remain intentional for back vs menu chrome.

## Verification

- Mobile Jest (`cd mobile && npx jest --watchAll=false`): **36 / 36 suites, 239 / 239 tests passing** (including new `query-hydration.test.ts`, `use-autosave-document.test.tsx`, `offline-mutation-queue.test.ts`, expanded `ui-primitives.test.tsx`, `task-smart-lists.test.ts`, and `overview-screen.test.tsx`).
- Root mobile tests (`node --test tests/mobile-*.test.mjs tests/poor-connection-chat-feel.test.mjs`): **80 / 80 tests passing**.
- Mobile TypeScript (`cd mobile && npx tsc --noEmit`): **0 errors in all new and modified files**.
