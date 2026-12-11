# Mobile UI audit report

Scope: the Expo iOS app at `/Users/alex/Projects/pearl/pearl/mobile` (repo root is the monorepo root).

## Completed — navigation / UI kit / stability cleanup (2026-04)

### Navigation & routing
- Shared `src/route-params.ts` (`parseSingleParam`, `parseEntryFrom`) used by drawer/home/settings routes.
- Invalid params redirect with `<Redirect href="/" />` (no bare `return null`).
- `RequireSignedIn` on substantive drawer leaves (agents, automations, notes, project note/file, agent-directory).
- `history/_layout.tsx` now has `unstable_settings.anchor = "index"`.
- Extended `src/overview-ui.ts` with task/note/project-file href helpers; projects hub uses `drawerProjectHref`.
- Centralized `navigateAfterDrawerClose` in `drawer-context.tsx`.
- Removed dead legacy shims: `agents/chat.tsx`, `issues/[id].tsx`.
- `mobile/AGENTS.md` documents `/agents` and `/agent-directory` as active.

### Settings UI kit
- `components/settings/native/*` deleted.
- Single kit at `components/ui/settings-form.tsx` composing `Section`, `SettingsCard`, `PillChip` (settings variant), `TextField`, `Text`, `SheetScaffold`.
- Maestro contracts preserved (`oneTimeCode`, `testID`s, destructive `accessibilityRole="alert"`).
- `Section` supports optional `title` / `footer`.

### Data loads & tasks / plugins
- Expanded `queryKeys` (task, profile, connections, grants, skills, plugin catalogs, finances entity/home/vehicle/tax/health).
- Settings/money/plugin/task-detail loads migrated to TanStack `useQuery` (no `void load()` effects).
- `TASK_ROW_ESTIMATED_HEIGHT` shared by hub + list; `use-create-task-form.ts` shared by create modal + quick-add.
- Task quick-add uses theme hooks instead of hardcoded hex; TaskCard `expandable` removed.
- Plugin: unused imports cleaned; `use-oauth-return-refresh.ts`; `plugin-catalog-section.tsx`; helpers reused in grants/email/calendar.

### Chat screen decomposition
- `chat-screen.tsx` ~460 lines (was ~1780).
- Hooks: `use-pending-message-auto-send`, `use-thread-message-projection`, `use-quick-path-stream`, `use-chat-send-pipeline` (+ `useChatSendState`), `use-chat-screen-chrome`.
- New Jest: `pending-message-auto-send.test.ts`, `quick-path-adapter-guards.test.ts`; expanded `ui-primitives.test.tsx`.

## Earlier pass (Library / Settings rows / TaskCard)

Library (`components/library`, `app/(drawer)/library`)
- Extracted pure helpers into `components/library/library-format.ts`.
- Shared `PillChip`, `EmptyState`, `LoadingCenter`, `groupedRowClassName`.
- `library/file.tsx` uses `parseSingleParam` + `StackScreen` + `EmptyState`.

Settings index rows
- Hand-rolled rows replaced with shared `SettingsRow`.
- Full-screen loaders → `LoadingCenter`.

## Known remaining loose ends

1. Pre-existing `tsc` noise (lucide/react-native typing in attachment-menu-popover, sign-in-screen, liquid-glass*, plus some `../lib/*` paths).
2. `task-smart-lists` Jest mapper still expects `@/lib/tasks/smart-lists` (pre-existing module resolution issue).
3. Some `react-hooks/exhaustive-deps` / `refs` lint warnings remain in chat hooks (same classes as pre-split `chat-screen`).
4. StyleSheet islands in drawer/auth/billing chrome not migrated to uniwind (out of this pass).
5. Dual detail stacks for goal/project/task/note (`(home)` vs drawer) remain intentional for back vs menu chrome.

## Verification

- Focused mobile Jest (pending auto-send, quick-path guards, live-reply, ui-primitives, turn-running, expected-replies, composer-hitl, overview-ui, task-elapsed): **pass**.
- Root `node --test tests/mobile-*.test.mjs tests/poor-connection-chat-feel.test.mjs`: **pass**.
