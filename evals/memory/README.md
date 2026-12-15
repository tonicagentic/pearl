# Pearl memory: rollout and local checks

## Rollout

1. Back up Postgres. Configure Pearl's existing user envelope master key
   (`USER_DATA_MASTER_KEY` or the active keyed equivalent) and retain old keys.
   New fact and health-note writes must not fall back to plaintext. The reviewed
   import also requires `BETTER_AUTH_SECRET` for account-bound undo receipts.
2. Apply `pnpm db:migrate` before deploying the new writer. Migration 0089
   stores encrypted facts and scope revisions. Migration 0090 backfills the
   visible-chat text index and installs its maintenance triggers. Rehearse this
   on a staging copy first: backfill time and locks depend on chat volume.
   Production needs neither pgvector nor a second inference service.
3. Stop old file writers before cutover. If this deployment used file memory,
   **keep its dedicated `EVE_MEMORY_BLOB_*` configuration attached**. An
   unconfigured store looks like a new installation. On first access each
   principal's legacy document is parsed, encrypted, verified and published
   atomically with a marker. Check indices, allocation counter and counts on
   representative accounts. Do not restore old writers after new saves or
   forgets: the Blob is a historical copy, not a replica. Keep scope markers
   even after clear. Account deletion removes legacy objects as well.
4. Check a real staging chat across two sessions, change Profile mid-thread,
   and verify history opt-out and clearing. Forgetting suppresses source chats
   from recall; it does not erase original chat transcripts. An entry without
   provenance can require suppressing all earlier history. Review legacy
   identity entries in Profile. ChatGPT import is separate and opt-in; never
   put export files, transcripts, or real candidate text in evals.

`PEARL_MEMORY_CONTEXT_TOKENS` sets the available context estimate (default
32,000, leaving 4,096 for generation). Core, matching facts and exchanges
have separate 1,000 / 1,500 / 2,500 estimated-token ceilings. Timeout falls
back to available evidence or empty replacements. Measure latency and hit
rate together so a timeout never counts as a fast successful retrieval.

## Reproduce with synthetic inputs

From the repo root:

```sh
node evals/memory/benchmark.ts
PEARL_TEST_MEMORY_PG=1 PEARL_TEST_PROFILE_PG=1 PEARL_TEST_RECALL_PG=1 \
  node --experimental-test-module-mocks --import ./scripts/register-at-alias.mjs \
  --test tests/memory-{store,recall,import}.test.ts tests/{chat-recall,profile-identity}.test.ts
```

Use a local development Postgres on localhost:5432, database `postgres`, with
`initdb` and `pg_ctl` on PATH. Storage tests roll back a private schema;
Profile and chat tests create disposable socket-only clusters. No app database
or real keys are needed. The warm provider test checks content on every timed
read, including fresh Profile data, chat evidence and a fact outside the core.

Optional macOS-only probes (Swift, local Foundation Models and Natural
Language assets; `semantic` also requires local pgvector):

```sh
node evals/memory/offline.ts reader
node evals/memory/offline.ts semantic
node evals/memory/offline.ts consolidation
```

These probes are independent and offline. The reader gets the same constrained
questions, greedy decoding and 1,000-token evidence budget in each arm. `turns`
uses the same lexical ranking over original utterances to isolate representation
from retrieval; actual SQL ranking and triggers are tested separately. `hits`
counts four evidence probes, `falseAlarms` counts context on two unsupported
queries, `correct` includes two answers, two extension choices and two
abstentions. Token counts are estimates summed over six prompts. First-token
time includes in-process ranking and on-device generation, not network or DB.

## Initial local observations (not release thresholds)

- At 2,048 distractors, direct turns and combined each got 4/4 evidence hits,
  0/2 false alarms and 6/6 constrained choices. They used 60 and 188 estimated
  evidence tokens respectively. Median first text: 183 and 193 ms versus
  173 ms without memory and 581 ms with file memory. File memory filled at
  42 distractors. This is a small paired format-selection test, not proof
  that combined beats turns or that open-ended actions will be correct.
- A separate warm signed-in provider run took 37.5 ms p95 on local Postgres
  (20 samples, 2,048 encrypted facts, a small chat history). Validate the
  150 ms target against production-shaped data, concurrency and network RTT.
- On six deliberately low-overlap paraphrases lexical retrieval missed all six.
  At cosine similarity 0.3, vector fallback found five but also returned hits
  on three of four unrelated questions. At 0.5 it recovered none. Don't persist
  embeddings until independent held-out results and a privacy review justify
  storing an additional representation of encrypted data.
- A separate on-device second pass recovered three injected misses. It first
  produced an unwanted write; after source-clause filtering, the rerun had
  zero unwanted or duplicate writes in ten scripted turns and cost about four
  seconds total. Measure actual missed saves, corrections, stale writes, consent
  and compute cost on held-out cases before enabling a background writer.
