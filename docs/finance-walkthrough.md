# Finance acceptance walkthrough

Use `tests/fixtures/finance-founder.ts`, an isolated finance database, and a mock bank. Never connect a real bank for this walkthrough. Repeat from Drawer → Finances and More → Finances. Back must preserve account, period, filters and scroll position.

1. With no accounts, open Taxes without linking. Try bank linking offline, cancel Link, then retry. Select the studio entity; on OAuth return, check that one connection exists. Add a personal bank and card. Return via Settings → Money → Connected banks. A newly available account must not silently attach to the wrong entity.
2. Delay institution confirmation. Record refresh request, institution check, cursor commit, visible transaction and classification completion separately. The last good rollup stays visible. Finish one bank and fail the other: retry only the failed one; login-required opens reconnect. Replay a late webhook, interrupt pagination, background and foreground, then check that counts and IDs are stable.
3. Open January 2026. Verify $6,000 income, two independent $8 purchases, $5 refund, $11 net purchases and $350 taxes paid. Neither transfer is income or spending. A $20 pending hold is visible outside posted totals. Drill into spend, category, merchant, register, bills, goals and plan; change month and return. Confirm failed edits can be retried.
4. Edit one purchase while offline, reconnect and verify its category everywhere. Preview a merchant rule, apply and undo. Decline a suggested transfer between unrelated equal amounts. Verify imported edits survive posting. Disconnect the bank: historical transactions remain, live balances stop. Relink without duplicate activity. Cancel permanent deletion.
5. Review all 152 offsetting rows. Inbox and pending items cannot be cleared; review is not statement verification. Save and resume each statement, test CSV sign mapping, omit one row, then omit an offsetting pair. Neither omission permits closing. Match all rows: studio $6,450, personal $350, card $61 owed. Change a posted amount after closing: retain the old snapshot and explicitly reopen.
6. From Income and Money settings, select the 2025 return and 2026 plan. Confirm the January IRS debit as a 2025 payment, match an existing manual entry and check it counts exactly once. Try unsupported residency, missing basis and incomplete prior-year data. Verify no unsupported amount appears as zero.
7. Review synthetic W-2 and 1099 files. Correct a line, reject another, retry after interruption, and try a duplicate upload and mismatched year. Check withholding, Schedule C deductions, estimated installments, refund or balance and workpapers against the same accepted inputs. Verify the filed flag is year-specific and export is user initiated.
8. Compare iOS, web and chat using the same ledger and dates. Confirm stale or unknown data is labeled, archived accounts do not inflate live balances, and no view calls a cleared list a verified statement.

## Reproduce locally

Run from the repository root with Node's module mocks and `initdb`/`pg_ctl` on PATH. The database suites start disposable Postgres clusters on private Unix sockets. They do not apply migrations to the configured application database.

```sh
PEARL_TEST_FINANCE_PG=1 PEARL_TEST_STATEMENT_PG=1 PEARL_TEST_CLASSIFY_PG=1 \
  node --import ./scripts/register-at-alias.mjs --experimental-strip-types \
  --experimental-test-module-mocks --test tests/finance-*.test.ts tests/plaid-*.test.ts \
  tests/statement-*.test.ts tests/tax-*.test.ts tests/transfer-pair.test.ts
pnpm --dir mobile exec jest --runInBand --silent
```

`mobile/__tests__/finance-replay.test.tsx` uses a controlled clock: a request starts at 0s, the bank check finishes at 4s, data commits at 6s, the active query is invalidated at 8s, and classification finishes at 12s. The follow-up invalidation at 16s picks up categorization without blocking the first read. In a separate delayed-webhook case there are five foreground checks, with cursor-only catch-up at 18s and 68s. These are fixture timings, not measured bank response times or device paint times.

## Rollout order

The Vercel production build applies pending [finance migrations](setup-and-deploy.md#pearl-finances--plaid-production) as the owner before building the matching server. Verify the server rollout before updating the mobile client. Migration `0016` leaves prior federal and state adjusted gross income unanswered until the user supplies them. The new client withholds disconnect if the server does not advertise archives. Do not mix older destructive disconnect handlers with the archive UI. Verify private Blob storage and the sandbox redirect configuration before testing file extraction and native Link on a dedicated test account. No e-filing or money movement is part of these flows.
