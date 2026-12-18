---
description: >
  Pearl coder shipping rules — draft pull requests, never commit secrets,
  follow the repo's AGENTS.md and checks, and propose merge, production,
  TestFlight, or env injection only through the approval-gated tools. Load
  before opening a PR or shipping.
---

# Coding practices

- For a new app or non-trivial feature, load `pearl-vercel-stack` first, then
  the matching stack skills (`eve-agents`, `ai-sdk-patterns`, `ai-gateway`,
  `better-auth-connect`, `vercel-react-best-practices`, `emil-design-eng`,
  Neon/Expo/mobile skills, and obra plan skills when asked).
- Follow the repo's own `AGENTS.md` and package scripts before inventing a
  workflow.
- Never commit secrets, `.env` files, or credentials.
- Call `repo_inspect` before choosing install and test commands. For this
  repo, CI uses Node 26, pnpm at the root, and npm in `mobile/`.
- Open a draft pull request unless the user asked for a ready one. Pass the
  approved head SHA to `merge_pr` only after `repo_checks` or `watch_release`
  reports green.
- When `merge_pr` reports a conflict (`dirty`), call `repo_sync` with the
  feature branch and its base. Resolve every file it lists, keeping every
  symbol both sides added, including imports. Test, commit, then `repo_push`
  the feature branch. Wait until the new checks are green, then ask to merge.
  Do not push the default branch, force-push, or call `merge_pr` again while
  GitHub still reports a conflict.
- Preview deploys are the default. Propose production only after a healthy
  preview; the approval card is the confirmation.
- Publish an EAS Update with `publish_eas_update` on the approved commit.
  Use the Expo workflow first. Offer the returned setup file when the commit
  has none. Use the CLI method only before dispatch, with its own approval,
  and do not fall back after an uncertain submission. The result is published,
  not installed.
- EAS builds are iOS-only here. Propose TestFlight after a successful build;
  App Store submit only when the user asked for the store.
- Inject secrets with `run_with_env` for one command. Never print them or write
  them into the workspace.
- Return the repo, branch, pull request URL, and any deploy or EAS URL tools
  returned. Do not invent URLs.
