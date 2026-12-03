# Mobile UI audit report

Scope: the Expo iOS app at `/Users/alex/Projects/pearl/mobile` (repo root is the monorepo root). This pass audited the Library, Settings, and task-card surfaces, standardized them onto the shared UI kit in `components/ui`, and added tests for the new pure helpers and shared primitives.

## Completed in this pass

Library (`components/library`, `app/(drawer)/library`)
- Extracted pure helpers into `components/library/library-format.ts` (kind/scope param parsing, `formatSize`, `formatSynced`, `formatNoteUpdatedAt`, `libraryEmptyCopy`, `parseSingleParam`, and the `LibraryCreateNoteBind` type, moved out of `library-hub-body.tsx`; `library-screen.tsx` imports the type from there).
- Replaced hand-rolled chips with the shared `PillChip` (`components/ui/pill-chip.tsx`); `HorizontalPillSubnav` now uses it too.
- Row chrome standardized: `groupedRowClassName`, `EmptyState`, `LoadingCenter`.
- `app/(drawer)/library/file.tsx` rewritten to use `parseSingleParam` + `StackScreen` + `EmptyState`.
- `app/(drawer)/library/_layout.tsx`: added `unstable_settings = { anchor: "index" }`.
- Removed the unreachable `case "library"` in `components/home/home-overview-pager.tsx`.
- `projectLinks` derivation in `library-hub-body.tsx` is now wrapped in `useMemo` (clears the `react-hooks/exhaustive-deps` warnings).

Settings
- Hand-rolled rows replaced with the shared `SettingsRow` (extended with optional `trailing`, optional icon/onPress, chevron only when pressable, pass-through `testID`/`accessibilityLabel`/`iconClassName`). Converted: `code-section.tsx` (CodePluginRow), `plugins-screen.tsx` (CatalogRow), `capability-detail.tsx`, `answers-screen.tsx` (SourceRow), `settings-screen.tsx` (AccountRow).
- Full-screen `ActivityIndicator` loading states replaced with `LoadingCenter` in the settings form screens (identity, plan, memory, account, billing, calendar, capabilities, usage, shop, skills, connected-agents, and the plugin panels). Inline save spinners were left alone.
- Route/auth fixes: `app/settings/connected-agents.tsx` wrapped in `RequireSignedIn`; dead route registration removed from `app/settings/_layout.tsx`.
- Dead code removed: duplicate "calendar" entry in answers SOURCES, `connectedPluginCount`, orphaned `components/settings/native/settings-form.ios.tsx`.
- Settings type fixes: `SettingsPicker` selection props, percent template in entity detail, `PluginLogo` id cast.

Task cards
- `components/assistant-ui/elements/task-card.tsx`: ad-hoc text/leading utilities removed (shared `Text` variants/tones win), meta/elapsed use `tone="muted"`, thinking label simplified, a11y label no longer hardcodes "transcript", web-only `data-slot` attributes removed.
- `DELEGATION_TOOLS` synced to the web set (9 tools) in `task-card.aurora.tsx` and `src/assistant-blocks.ts`.
- Task-row "Overdue/Due" meta uses `localTodayIso()` instead of UTC.

## Tests added/updated
- `__tests__/task-elapsed.test.ts` (10 tests): `formatElapsed`, `elapsedMsForRun`, `stabilizeSubagentRuns`, `TASK_PAGE_SIZE`.
- `__tests__/library-format.test.ts` (5 tests): `parseKindParam`, `formatSize`, `formatSynced`, `formatNoteUpdatedAt`, `libraryEmptyCopy`.
- `__tests__/ui-primitives.test.tsx` (8 tests): `SettingsCard`, `Section`, `SettingsRow` (render + press + chevron suppression), `PillChip`, `TaskCard` (label/meta/result rendering, header press, chevron suppression).
- `task-smart-lists` meta-derivation test.

Full suite: 30 suites / 201 tests, all passing.

## Known remaining loose ends (not yet fixed)

1. `react-hooks/set-state-in-effect` errors (data load triggered by `useEffect(() => void load())`) in ~25 files, e.g.: `components/tasks/task-row.tsx:49`, `components/tasks/create-task-modal.tsx:40`, `components/tasks/task-quick-add-card.tsx:72`, `components/settings/account-screen.tsx:45,52`, `components/settings/connected-agents-screen.tsx:49`, `components/settings/grants-list.tsx:77`, `components/settings/identity-screen.tsx:154`, the `components/settings/money/*-screen.tsx` files, `components/settings/plugins-screen.tsx:56`, and the `components/settings/plugins/plugin-*-panel.tsx` files.
2. Unused imports in the plugin panels (`plugin-expo/github/vercel/connection`) and copy-paste boilerplate across the `components/settings/plugins/*` files.
3. Task list cleanups: `estimatedItemSize` drift (56 vs 64 in task lists), task-row/task-detail duplicated persist/save logic, task-date-field platform parity (Android auto-close vs iOS), task-quick-add-card hardcoded hex fallbacks.
4. Task-card contract: `expandable` prop has no expand/collapse behavior; RN task card vs web transcript/children API still diverge.
5. StyleSheet leftovers in `components/settings/settings-modal-chrome.tsx` and `components/settings/billing-gate-screen.tsx` (many other files also use StyleSheet).
6. Two parallel Settings kits: `components/settings/native` (SettingsSection/SettingsButton/SettingsField/SettingsPicker/SettingsForm) vs the shared `components/ui` kit — ~25 files still import the native kit.
7. Repo-wide lint/tsc debt: exhaustive-deps warnings, `Array<T>`/`no-require-imports` warnings, and ~42 pre-existing tsc errors (mostly lucide/react-native typing in `attachment-menu-popover`, `sign-in-screen`, `liquid-glass*`, plus `../lib/*`).

## Verification commands

- `npx jest` -> 30 suites / 201 tests, all passing.
- `npx eslint <touched files>` -> clean on the new/edited files except the pre-existing `set-state-in-effect`, `exhaustive-deps`, and unused-import warnings listed above.
- `npx tsc --noEmit` -> ~42 pre-existing errors; none in the files touched in this pass (the earlier hit, `components/library/library-screen.tsx` importing a missing `LibraryCreateNoteBind` from `library-format`, is fixed).
