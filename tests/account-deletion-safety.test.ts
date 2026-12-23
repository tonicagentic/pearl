import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";

test("account deletion aborts when finance cleanup fails", async () => {
  const source = await readFile("lib/account/delete-account.ts", "utf8");
  const cleanup = source.indexOf(
    "const financeBlobUrls = await deleteFinanceDataForUser(userId);",
  );
  const nextCleanup = source.indexOf("let mainBlobTargets", cleanup);
  const deleteUser = source.indexOf("await db.delete(user)", cleanup);

  assert.ok(cleanup >= 0, "finance cleanup must be awaited directly");
  assert.ok(nextCleanup > cleanup);
  assert.doesNotMatch(
    source.slice(cleanup, nextCleanup),
    /\bcatch\b/,
    "finance cleanup errors must propagate instead of orphaning ledger rows",
  );
  assert.ok(
    deleteUser > cleanup,
    "the public user may only be deleted after finance cleanup succeeds",
  );
});
