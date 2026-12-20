import assert from "node:assert/strict";
import { test } from "node:test";

import {
  createBusinessEntity,
  loadBusinessHub,
  upsertBusinessResource,
} from "@/lib/business/hubs";
import {
  financeAccounts,
  financeCategories,
  financeCategoryGroups,
  financeContacts,
  financeTransactions,
  getDb,
  withUserDb,
} from "@/lib/finance/db";
import { startFinancePostgres } from "./fixtures/finance-postgres.ts";

test("business hub computes contractor readiness from YTD payments", {
  skip: process.env.PEARL_TEST_FINANCE_PG !== "1",
}, async (t) => {
  await startFinancePostgres(t);
  const userId = "user_payee_ready";
  const currentYear = new Date().getUTCFullYear();
  const paymentDate = new Date(Date.UTC(currentYear, 5, 12, 12, 0, 0));

  await withUserDb(userId, async () => {
    const hubId = await createBusinessEntity({
      name: "Acme Studio",
      taxClass: "disregarded",
      formationState: "CA",
    });
    const db = getDb();

    const [contact] = await db.insert(financeContacts).values({
      userId,
      name: "Taylor Contractor",
      kind: "person",
    }).returning({ id: financeContacts.id });
    assert.ok(contact?.id);

    const [group] = await db.insert(financeCategoryGroups).values({
      userId,
      name: "Operations",
      slug: "operations",
      kind: "cash_only",
      sortOrder: 0,
    }).returning({ id: financeCategoryGroups.id });
    assert.ok(group?.id);

    const [category] = await db.insert(financeCategories).values({
      userId,
      groupId: group.id,
      name: "Contractor Labor",
      slug: "contractor-labor",
      sortOrder: 0,
    }).returning({ id: financeCategories.id });
    assert.ok(category?.id);

    const [account] = await db.insert(financeAccounts).values({
      userId,
      entityId: hubId,
      name: "Business Checking",
      type: "bank",
      source: "manual",
      currency: "USD",
      balance: "0",
    }).returning({ id: financeAccounts.id });
    assert.ok(account?.id);

    const payeeResult = await upsertBusinessResource(hubId, "payee", {
      displayName: "Taylor Contractor",
      contactId: contact.id,
      kind: "contractor",
      w9Status: "missing",
      onboardingStatus: "onboarding",
      is1099Eligible: true,
    });
    assert.ok(payeeResult?.id);

    await db.insert(financeTransactions).values({
      userId,
      accountId: account.id,
      entityId: hubId,
      date: paymentDate,
      amount: "-850.00",
      type: "expense",
      categoryId: category.id,
      contactId: contact.id,
      memo: "Contractor payout",
    });

    const before = await loadBusinessHub(hubId);
    assert.ok(before);
    assert.equal(before!.payees.length, 1);
    assert.equal(before!.payees[0]!.ytdPaid, 850);
    assert.equal(before!.payees[0]!.readinessStatus, "missing_w9");
    assert.equal(before!.contractorReadiness.counts.missing_w9, 1);

    await upsertBusinessResource(hubId, "payee", {
      id: before!.payees[0]!.id,
      displayName: before!.payees[0]!.displayName,
      contactId: before!.payees[0]!.contactId,
      kind: before!.payees[0]!.kind,
      w9Status: "verified",
      tinLast4: "1234",
      onboardingStatus: "active",
      is1099Eligible: true,
    });

    const after = await loadBusinessHub(hubId);
    assert.ok(after);
    assert.equal(after!.payees[0]!.w9Status, "verified");
    assert.equal(after!.payees[0]!.readinessStatus, "ready");
    assert.equal(after!.contractorReadiness.counts.ready, 1);
  });
});
