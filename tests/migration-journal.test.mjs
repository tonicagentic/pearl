import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { test } from "node:test";

test("the newest main database migration is registered in the Drizzle journal", async () => {
  const directory = "lib/db/migrations";
  const sqlTags = (await readdir(directory))
    .filter((name) => name.endsWith(".sql"))
    .map((name) => name.slice(0, -4))
    .sort();
  const journal = JSON.parse(
    await readFile(`${directory}/meta/_journal.json`, "utf8"),
  );
  assert.equal(journal.entries.at(-1)?.tag, sqlTags.at(-1));
});
