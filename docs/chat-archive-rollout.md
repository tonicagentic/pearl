# Chat archive rollout

This runbook describes rollout gates, not deployment status. See
[System architecture](../app/docs/api/content/architecture.mdx#saved-history-live-replay-and-replacement-context)
for the differences between saved history, eve replay, and replacement context.

## Capture before switching reads

1. Apply `0107_chat_archive` and `0108_chat_create_key` in the target
   environment before enabling capture and server-bound prepares. Verify the retention
   job leaves `chat_event` rows intact; file-revision cleanup is independent.
2. Set `PEARL_CHAT_ARCHIVE_SERVER=1` for the capture rollout and leave
   `PEARL_CHAT_ARCHIVE_READS` unset. Keep legacy readers and writes including
   `/sync` available. Check the app and eve services have the intended
   configuration. Verify that archive hooks and scheduled maintenance run.
3. Use the `[chat-archive] coverage` counters to track backfilled chats,
   unscanned legacy tails, detected legacy gaps, and pending or unavailable
   sessions. The legacy-text and archive-only counters identify candidates
   for comparing the two paths.
   The counts are not a parity measurement. Backfill projects retained
   event rows and stored voice and legacy quick turns. Repair makes bounded
   reads from verified eve sessions during execution and at session end.
   Neither source can recover data it no longer has.
4. Record what was recovered from each source and what remains missing or
   unverified. If an authorized backup is available, inspect it in isolation
   for already-pruned rows, preserving ownership and deletions. Don't copy
   raw events into the archive or treat a backup restore as a reason to
   resurrect a deleted chat. An empty read or missing end marker is not
   evidence that recovery is complete. Don't change private Workflow
   retention to make the gate pass.

## Verify before opting readers in

- Start a first turn through the server-bound path, obtain its delivery
  receipt, then disconnect every client without uploading events. Verify
  the owner can reopen the submitted message and finalized reply. Exercise
  missed or replayed hooks and a truncated stream read; verify repair resumes
  at a complete line boundary without creating duplicates.
- Run a scheduled automation and a custom-agent routine with no app open.
  Their dispatchers bind the session before sending when capture is enabled.
- Compare archive and legacy history for the same chats across long
  scrollback, previews, search, and offline history on participating
  clients. Compare ordered user-visible entries and eligible references,
  not raw event row counts. Verify mixed voice and legacy quick turns don't
  appear twice. Temporary chats must not create archive history. Capture
  and record discrepancies, including missing sources, before switching reads.
  Include imported messages whose original rows may have been pruned, and
  run repair between offline pages to check that clients don't replace a
  complete local copy with a mixed revision.
- Test both an old and a new client reopening the same chat, `/sync`
  compatibility, read markers, live resume, a lost delivery acknowledgment,
  and session expiry or replacement. Verify saved history stays readable
  after expiry and the replacement receives only authorized, bounded text
  without re-running tools or reopening approvals.
- Check that another account can't read a chat or resolve its attachment
  IDs, and that deleting a chat during repair or backfill doesn't recreate
  it. Retry its server-bound first prepare after deletion or receipt expiry
  and verify it returns a conflict without starting a new session. Verify the
  archive contains no raw tool arguments or results, hidden
  reasoning, credential fields, or file bytes.

## Switch readers and keep a rollback path

Enable `PEARL_CHAT_ARCHIVE_READS=1` alongside the server flag only after
no-client capture and measured parity pass for the readers being switched.
Keep a legacy read path for unsupported clients and chats that need it.
Stop requiring transcript uploads from upgraded clients only after verifying
their history, resume, and fallback paths; keep `/sync` for installed clients.
In the currently installed eve client, a saved cursor without matching
hydrated events starts replay at line zero. A Pearl archive page or repair
cursor isn't a substitute for complete-line eve events. Before suppressing
uploads, verify that active sessions can hydrate from a compatible server-side
replay window or replay from an earlier available boundary. A `/sync` cursor
update alone cannot advance past the complete lines the server has stored.

If parity regresses, halt the reader rollout. Check whether the affected
turns are also available through legacy history before falling back; turns
captured with no client uploads may only be in the archive. Keep capture,
repair, and both stores intact while investigating. Don't re-enable
`chat_event` pruning until archive coverage and remaining legacy resume needs
are verified. Pearl's agent recall also still indexes `chat_event`; migrate
that source or verify equivalent recall coverage before pruning indexed rows.
