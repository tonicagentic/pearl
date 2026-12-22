/**
 * Seed the GMAIL_MOCK fixture mailbox (test@tonicagentic.com) for the
 * local-dev eval principal. Requires GMAIL_MOCK=1 at runtime for tools to
 * treat the row as connected.
 */

import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { and, eq } from "drizzle-orm";

import {
  GMAIL_MOCK_EMAIL,
  loadGmailMockFixture,
  resetGmailMockStore,
  type GmailMockFixtureFile,
} from "../../lib/agent/gmail-mock.ts";
import {
  googleWorkspaceSubjectId,
  mailboxSubjectId,
} from "../../lib/mail/subjects.ts";

const EVAL_PRINCIPAL = "local-dev";

const FIXTURE_PATH = join(
  dirname(fileURLToPath(import.meta.url)),
  "../mail/fixtures/inbox.json",
);

export type SeededMockMailbox = {
  readonly mailboxId: string;
  readonly emailLabel: string;
  readonly principalId: string;
  readonly threads: readonly {
    readonly id: string;
    readonly subject?: string;
    readonly from?: string;
  }[];
};

/** Wipe prior mock mail_account rows for the eval principal, then seed. */
export async function seedMockMailbox(opts?: {
  readonly principalId?: string;
}): Promise<SeededMockMailbox> {
  const principalId = opts?.principalId ?? EVAL_PRINCIPAL;
  const { ensureUserForPrincipal } = await import("../../lib/db/issues.ts");
  const { db } = await import("../../lib/db/client.ts");
  const { mailAccount } = await import("../../lib/db/schema.ts");

  await ensureUserForPrincipal({
    principalId,
    attributes: {
      name: "Local Dev",
      email: "local-dev@eve.local",
    },
  });

  await db
    .delete(mailAccount)
    .where(eq(mailAccount.userId, principalId));

  const raw = await readFile(FIXTURE_PATH, "utf8");
  const fixture = JSON.parse(raw) as GmailMockFixtureFile;
  resetGmailMockStore();
  const inbox = loadGmailMockFixture(fixture);

  const id = "mailbox_mock_test_tonic";
  await db.insert(mailAccount).values({
    id,
    userId: principalId,
    subjectId: mailboxSubjectId(principalId, id),
    workspaceSubjectId: googleWorkspaceSubjectId(principalId, id),
    emailLabel: GMAIL_MOCK_EMAIL,
  });

  // Ensure only one row (idempotent id).
  const rows = await db
    .select()
    .from(mailAccount)
    .where(
      and(eq(mailAccount.userId, principalId), eq(mailAccount.id, id)),
    )
    .limit(1);
  const row = rows[0];
  if (!row) throw new Error("Failed to seed mock mail_account.");

  return {
    mailboxId: row.id,
    emailLabel: row.emailLabel ?? GMAIL_MOCK_EMAIL,
    principalId,
    threads: inbox.threads.map((thread) => ({
      id: thread.id,
      subject: thread.messages[0]?.subject,
      from: thread.messages[0]?.from,
    })),
  };
}

export async function clearMockMailbox(opts?: {
  readonly principalId?: string;
}): Promise<void> {
  const principalId = opts?.principalId ?? EVAL_PRINCIPAL;
  const { db } = await import("../../lib/db/client.ts");
  const { mailAccount } = await import("../../lib/db/schema.ts");
  await db.delete(mailAccount).where(eq(mailAccount.userId, principalId));
  resetGmailMockStore();
}
