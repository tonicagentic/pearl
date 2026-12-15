# Same-session work modes

Apply `0087_chat_work_mode.sql` and `0088_sandbox_billing_deadline.sql` with
the normal migration runner (`pnpm db:migrate`) before deploying the agent or
chat API. The first seeds existing specialist chats once. The second caps Code
usage at each VM's expiry, even if billing is reconciled after a long pause.
`builtinSpecialistKey` still controls filing; `workMode` controls the
next turn. Changing it does not switch the eve session, model, project, Agent/Plan
setting or a pending approval. A temporary chat has no persisted preference.

## Rollout

Set `PEARL_INLINE_MODES` on the agent and the eval runner. Unset enables
`researcher,designer,mail,updates,list-builder`. A comma-separated value replaces
that set. `all` includes `coder`; `off` restores specialist handoffs without
losing saved choices. Auto picks from the same modes by local intent. Existing
background tasks can still resume by task ID.

Before enabling Code in production, use `all` in a private staging deployment
with a disposable signed-in account and test repository:

1. Confirm a normal question opens no Code VM. Pin Research on web, reopen
   in Expo and switch to Code. Ask for an edit and test on a feature branch.
   Verify the root chat has no `child.opened`, and that the project Drive and
   writing files remain separate from the checkout.
2. Resume the sandbox and confirm uncommitted changes survive. Decline a push,
   then request one again. Verify the approved branch and SHA, draft PR, preview
   and deploy watch in both clients. Never approve a production deployment as
   part of this check.
3. Switch to Auto during an approval. Verify that the next send uses Auto,
   the pending action is unchanged, Plan mode blocks mutations and ending
   the session removes the VM, snapshots and open billing meter.

## Checks

Run the offline fixtures with `node --import ./scripts/register-at-alias.mjs --test tests/work-profile.test.ts tests/code-workspace.test.ts tests/code-shipping.test.ts tests/inline-code-result.test.ts`
and `pnpm --dir mobile exec jest --runInBand --watchman=false task-card`.
Provider mocks exercise the integration contract, not a live VM.

`node scripts/chat-benchmark.mjs --scenario=modes --runs=10` previews the
cold/warm Research → Code → follow-up workload. `--live` performs billed
sends and requires `QUICK_TTFT_BASE_URL` plus a disposable `QUICK_TTFT_TOKEN`
or `QUICK_TTFT_COOKIE`. Run on matched builds and compare `simple`, `tool`
and `modes` with `--arms=cold,warm`. Compare p50/p90 for first useful tool
and completion, plus model calls and prompt tokens. Interactive mode samples
fail if a child opens. Do not count first delta as first paint: use
`NEXT_PUBLIC_STREAM_TRACE=1` (`pearl:word`) or `EXPO_PUBLIC_STREAM_TRACE=1`
(development `paint` with stage `word`) on the client. Check schema counts
and query counts in staging traces. Hold rollout on any routine regression.
`pnpm exec eve eval --list` only discovers cases; actual behavior evals
require a configured test target and incur provider charges.
