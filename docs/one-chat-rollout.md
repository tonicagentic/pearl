# One Pearl chat: rollout and measurement

The web and mobile composer both use their existing eve writer. Intent can
create an idle session, not a conversation row or a model call. Preparing a
send creates or binds the row with a retry-stable request ID. A delivery
receipt is different from a preparation receipt: reconnect to the same
session after an ambiguous delivery. Do not automatically resend it.

## Deploy in order

1. Apply the existing migrations through 0083, then 0084–0086 before deploying
   the new backend. Verify the `chat_writer`, `chat_history_receipt` and
   `chat_presence_enqueue` triggers, and the `reserve_pearl_spend` function.
   Configure `CRON_SECRET` for `/api/cron/chat-presence`. The cron is a
   fallback for queued silent presence updates, not a chat keepalive.
2. Keep the compatibility endpoint available while rolling out updated web
   and native bundles by cohort. Don't run a shadow model. `chat.kind` is
   explicit; `mode=durable` on the old wire means Jobs, `mode=quick` means
   ordinary chats. Neither selects a model or a transport. Existing Job
   links are backfilled once. Never reset `eve_only` or clear original
   transcripts as part of a rollback.
3. Roll back new clients by reverting the client rollout, keeping the new
   API, triggers and cursor handling. Older clients receive an escalation
   response for migrated conversations. A legacy write racing migration
   cannot overwrite the imported transcript.
4. Only after supported clients have upgraded and the gates below pass, set
   `PEARL_LEGACY_CHAT=off` (426 for old requests). Verify no supported client
   hits that endpoint before removing the legacy runner, prompt, handoffs
   and old-client tests. Keep the transcript readers.

## Release checks

- Use a disposable migrated local database for the integration suite, with
  `PEARL_TEST_POSTGRES=1` and local `DATABASE_URL`. Run `pnpm test`,
  `pnpm typecheck` and `pnpm exec eve build --skip-sandbox-prewarm`. In
  `mobile`, run `npx tsc --noEmit`, `npm test -- --runInBand`, and `npm run lint`.
- Run `pnpm exec eve eval behavior/simple-question behavior/weather-followup
  behavior/hitl-confirmation behavior/long-thread-recall introspection --strict
  --skip-report` against isolated synthetic data. Run `behavior/connect-and-read`
  with `PEARL_EVAL_TOOL_STUBS=1` only on a test target authorized to replace
  tools. Do not enable replacement for production users.
- `pnpm bench:chat` is a dry run. For billed runs supply `QUICK_TTFT_BASE_URL`
  and a dedicated test account's `QUICK_TTFT_TOKEN` or `QUICK_TTFT_COOKIE`.
  Use `pnpm bench:chat --live --scenario=simple --runs=10 --gate`. The `quick`,
  `cold` and `warm` arms pin Sol medium; `adaptive` uses the implicit picker.
  The client waits between quota windows; use an otherwise idle test account.
  Re-run for `--scenario=reflection` and `--scenario=tool` without `--gate`.
  Record the device and transport separately; don't pool cellular and Wi-Fi.
- `--gate` requires at least 10 matched `warm` and `quick` runs. It checks
  first **text delta**, correct answers and median model cost, not visible
  feedback or paint. When included, `adaptive` must also pass against `quick`.
  Missing per-call pricing fails the gate. On web use `NEXT_PUBLIC_STREAM_TRACE=1`
  and the `pearl:` performance measures. On native use a development build
  with `EXPO_PUBLIC_STREAM_TRACE=1` and the `[stream-ui]` timings. Markers
  approximate the frame after render. Verify short settled replies and
  missed frames with an actual device recording. Require feedback within
  100 ms and warm first word p50 ≤ 1 s / p90 ≤ 2 s. Compare completed-turn
  median model cost within 10% of the matched control. Count tool charges
  and hosting costs (including abandoned prewarms) separately from model
  spend; don't treat an absent price or a failed turn as free.
- Run `pnpm bench:chat --live --scenario=long --arms=warm` against an
  otherwise identical build for each compaction setting. Omitting
  `PEARL_COMPACTION_THRESHOLD` uses Pearl's 75% default. Set it to `0.90`
  **at build time** for the comparison with eve's default threshold.
  Compare 100 completed turns, total cost, p90 latency, compaction spikes,
  final recall and scrollback after reopening. A run that never compacts
  cannot decide the threshold. Keep the current setting unless recall
  holds and total thread cost improves.
- Exercise typing then leaving, offline and capped sends, interrupted
  preparation, cancel during generation, reconnect after acceptance, and
  approve/reject. Open a mixed voice/legacy thread from an old client and
  a new client. Verify one copy of each line, no replayed actions, and a
  working follow-up after session expiry. Check Jobs and scheduled results
  separately from ordinary history.
