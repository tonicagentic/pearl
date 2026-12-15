# Offline iOS release checks

Deploy the main database migration `0083_offline_mutations.sql` and finance
migration `0017_offline_receipts.sql` before the API and client. Use a fresh
preview or production iOS binary (app runtime `0.1.12`), not Expo Go or an OTA
for a previous runtime. Use a disposable account with synthetic data.

## Device acceptance

Repeat with allowance available and exhausted. Check the server request log
and usage ledger for each run.

1. Sign in online. Let the initial download finish without opening the test
   documents. Include an old completed task, a saved quick chat, a voice turn,
   a long retained conversation, a wiki page, an earlier tax year and a bill.
   Pin one binary file; leave a different binary unopened. Interrupt the first
   download and verify that relaunching resumes it. Missing text must never
   become a blank editable document.
2. Enable airplane mode and ensure Wi-Fi is off. Force quit Pearl and reopen
   it. Search for text inside the unopened documents and conversations. Check
   that saved messages are readable, temporary chats are absent, the pinned
   file opens, and the unopened binary explains how to download it.
3. Create a project, a linked goal, task and note. Edit the note, resolve the
   task, move a chat, rename another, delete a quote, upload a local file and
   pause a schedule. Change a category, bill and tax input and correct a manual
   transaction. Verify totals and pending counts survive another force quit.
   Bank linking, live refresh and statement closing must remain unavailable.
4. Type a chat draft. Standard and quick sends, retries and voice must remain
   blocked offline. Reconnect without tapping Send. Confirm exactly one copy
   of each record, correct relationships, no automatic message or financial
   finalization, and the server schedule matching the local change. At the
   cap, check that manual edits still work, the draft is still unsent, billing
   recovery is reachable and the ledger has no paid calls from these actions.
5. Edit the same note from another device while offline. On reconnect, verify
   the review sheet shows both versions and other records continue to sync.
   Exercise retry, discard and explicit overwrite on separate conflicts.
6. Expire the server session with changes pending. Check that signing in as a
   different user cannot display or sync the first user's work. Sign back in
   as the original user to recover it. Explicit sign-out must warn before
   discarding unsynced edits. Verify account deletion also removes local data.
7. On upgrade from the prior build, check migration of a pending outbox before
   deletion of the old account directory. Inspect the app container for backup
   exclusion of `Documents/pearl-private` and removal of temporary previews.

## Local verification

From `mobile/`, run `npx tsc --noEmit`, `npx jest --runInBand`, `npx expo lint`
and `npx expo export --platform ios --output-dir /tmp/pearl-ios-export`.
The SQLite tests use Node's `node:sqlite`. To test the native codec separately
on an Apple Silicon Mac with an iOS simulator booted:

```sh
xcrun --sdk iphonesimulator clang -target arm64-apple-ios16.4-simulator \
  -Inode_modules/expo-sqlite/vendor/sqlcipher -DSQLITE_TEMP_STORE=2 \
  -DSQLITE_ENABLE_FTS5=1 -DSQLITE_HAS_CODEC=1 -DSQLCIPHER_CRYPTO_CC \
  -DSQLITE_EXTRA_INIT=sqlcipher_extra_init -DSQLITE_EXTRA_SHUTDOWN=sqlcipher_extra_shutdown \
  -DNDEBUG -framework Security -framework CoreFoundation \
  node_modules/expo-sqlite/vendor/sqlcipher/sqlite3.c scripts/verify-offline-cipher.c \
  -o /tmp/pearl-cipher-verify
xcrun simctl spawn booted /tmp/pearl-cipher-verify
```

From the repository root, with local PostgreSQL tools available:

```sh
PEARL_TEST_HISTORY_PG=1 PEARL_TEST_FINANCE_PG=1 PEARL_TEST_POSTGRES=1 \
  node --experimental-test-module-mocks --import ./scripts/register-at-alias.mjs \
  --experimental-strip-types --test tests/optional-ai.test.ts tests/offline-history.test.ts \
  tests/offline-mutations.test.ts tests/finance-offline.test.ts \
  tests/mobile-send-retry.test.mjs tests/tax-inputs.test.ts
```
