import { defineDynamic, defineTool } from "eve/tools";
import { once } from "eve/tools/approval";
import { z } from "zod";

import {
  ReviewConflict,
  resolveClassificationReview,
} from "@/lib/finance/classification-review";
import { resolvePlaidReview } from "@/lib/finance/plaid-reviews";
import { prisma } from "@/lib/finance/prisma";
import { setTransactionsReconciled } from "@/lib/finance/reconcile-clear";
import { reviewBlocker } from "@/lib/finance/transaction-status";
import { withFinanceUserWrite } from "../lib/finance-tool-helpers.ts";
import { isPlanMode, planModeBlocked } from "../lib/turn-context.ts";

const recategorizeItemSchema = z
  .object({
    transactionId: z.string().min(1),
    categoryId: z.string().min(1).nullish(),
    categorySlug: z.string().min(1).nullish(),
    clearCategory: z.boolean().nullish(),
    type: z.string().min(1).nullish(),
    why: z.string().max(1_000).nullish(),
    billId: z.string().nullish(),
    tripId: z.string().nullish(),
    counterpartyAccountId: z.string().nullish(),
    reviewed: z.boolean().nullish(),
  })
  .superRefine((value, issue) => {
    const categoryInputs = Number(Boolean(value.categoryId)) +
      Number(Boolean(value.categorySlug)) +
      Number(Boolean(value.clearCategory));
    if (categoryInputs > 1) {
      issue.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Set at most one of categoryId, categorySlug, or clearCategory.",
        path: ["categoryId"],
      });
    }
  });

const reviewBatchSchema = z.object({
  accountId: z.string().min(1),
  reviewed: z.boolean().nullish().describe("Defaults to true (mark reviewed)."),
  transactionIds: z.array(z.string().min(1)).min(1).max(500),
});

const duplicateResolutionSchema = z.discriminatedUnion("source", [
  z.object({
    source: z.literal("plaid"),
    reviewId: z.string().regex(/^[a-f0-9]{64}$/),
    action: z.enum(["keep", "skip", "import"]),
  }),
  z.object({
    source: z.literal("classification"),
    reviewId: z.string().min(1).max(256),
    action: z.enum(["keep", "undo", "correct", "pair"]),
    categoryId: z.string().min(1).max(256).nullish(),
  }),
]);

async function resolveCategoryId(input: {
  categoryId?: string | null;
  categorySlug?: string | null;
  clearCategory?: boolean | null;
}): Promise<string | null | undefined> {
  if (input.clearCategory) return null;
  if (input.categoryId?.trim()) return input.categoryId.trim();
  if (input.categorySlug?.trim()) {
    const category = await prisma.category.findFirst({
      where: { slug: input.categorySlug.trim(), isArchived: false },
      select: { id: true },
    });
    if (!category) throw new Error(`Unknown category slug: ${input.categorySlug}`);
    return category.id;
  }
  return undefined;
}

async function patchTransactionLite(
  id: string,
  input: {
    categoryId?: string | null;
    type?: string;
    why?: string | null;
    billId?: string | null;
    tripId?: string | null;
    counterpartyAccountId?: string | null;
    reconcile?: boolean;
  },
) {
  const existing = await prisma.transaction.findUnique({
    where: { id },
    select: {
      id: true,
      pending: true,
      plaidReviewReason: true,
      reconciledAt: true,
      categoryId: true,
      category: { select: { slug: true } },
    },
  });
  if (!existing) throw new Error("Transaction not found");

  let categorySlug = existing.category?.slug ?? null;
  if (input.categoryId !== undefined && input.categoryId !== null) {
    const category = await prisma.category.findUnique({
      where: { id: input.categoryId },
      select: { slug: true },
    });
    if (!category) throw new Error("Category not found");
    categorySlug = category.slug;
  } else if (input.categoryId === null) {
    categorySlug = null;
  }

  if (input.reconcile === true) {
    const blocker = reviewBlocker({
      pending: existing.pending,
      plaidReviewReason: existing.plaidReviewReason,
      categoryId: input.categoryId === undefined ? existing.categoryId : input.categoryId,
      categorySlug,
      uncategorizedId: null,
    });
    if (blocker) throw new Error(blocker);
  }

  await prisma.transaction.update({
    where: { id },
    data: {
      ...(input.categoryId !== undefined ? { categoryId: input.categoryId } : {}),
      ...(input.type !== undefined ? { type: input.type } : {}),
      ...(input.why !== undefined ? { why: input.why } : {}),
      ...(input.billId !== undefined ? { billId: input.billId } : {}),
      ...(input.tripId !== undefined ? { tripId: input.tripId } : {}),
      ...(input.counterpartyAccountId !== undefined
        ? { counterpartyAccountId: input.counterpartyAccountId }
        : {}),
      ...(input.reconcile === true
        ? { reconciledAt: existing.reconciledAt ?? new Date() }
        : input.reconcile === false
          ? { reconciledAt: null }
          : {}),
    },
  });
}

async function reconcileAccountTransactionsLite(
  accountId: string,
  transactionIds: string[],
  reconciled: boolean,
) {
  const owned = await prisma.transaction.findMany({
    where: { id: { in: transactionIds }, accountId },
    select: {
      id: true,
      pending: true,
      categoryId: true,
      reconciledAt: true,
      plaidReviewReason: true,
      category: { select: { slug: true } },
    },
  });
  const byId = new Map(owned.map((t) => [t.id, t]));
  const reasons: Record<string, number> = {};
  const skippedRows: { id: string; reason: string }[] = [];
  const ids: string[] = [];
  for (const id of new Set(transactionIds)) {
    const t = byId.get(id);
    let reason: string | null = null;
    if (!t) reason = "Not in this account";
    else if (reconciled) {
      reason = t.reconciledAt ? "Already reviewed" : reviewBlocker({
        ...t,
        categorySlug: t.category?.slug ?? null,
        uncategorizedId: null,
      });
    }
    if (reason) {
      reasons[reason] = (reasons[reason] ?? 0) + 1;
      skippedRows.push({ id, reason });
    } else {
      ids.push(id);
    }
  }
  const result = await setTransactionsReconciled(ids, reconciled, {
    requireCategorized: reconciled,
  });
  const skipped = new Set(transactionIds).size - result.updated;
  return { accountId, ...result, skipped, reasons, skippedRows };
}

const tools = {
  recategorize_finance_transactions: defineTool({
    deferred: true,
    approval: {
      request: once(),
      prompt: ({ input }) =>
        `Recategorize ${input.items.length} finance transaction(s)?`,
    },
    description:
      "Recategorize one or many Pearl Finances transactions in a single call. " +
      "Supports category by id or slug, optional type/why/bill/trip edits, and reviewed state.",
    inputSchema: z.object({
      items: z.array(recategorizeItemSchema).min(1).max(200),
    }),
    async execute(input, ctx) {
      if (isPlanMode()) return planModeBlocked("recategorize_finance_transactions");
      const result = await withFinanceUserWrite(ctx.session.auth.current, async () => {
        const outcomes: Array<{
          transactionId: string;
          status: "updated" | "skipped";
          reason?: string;
          changes?: {
            categoryId?: string | null;
            type?: string;
            reviewed?: boolean;
          };
        }> = [];
        for (const item of input.items) {
          try {
            const categoryId = await resolveCategoryId(item);
            const reconcile = item.reviewed == null ? undefined : item.reviewed;
            await patchTransactionLite(item.transactionId, {
              ...(categoryId !== undefined ? { categoryId } : {}),
              ...(item.type !== undefined ? { type: item.type ?? undefined } : {}),
              ...(item.why !== undefined ? { why: item.why ?? null } : {}),
              ...(item.billId !== undefined ? { billId: item.billId ?? null } : {}),
              ...(item.tripId !== undefined ? { tripId: item.tripId ?? null } : {}),
              ...(item.counterpartyAccountId !== undefined
                ? { counterpartyAccountId: item.counterpartyAccountId ?? null }
                : {}),
              ...(reconcile !== undefined ? { reconcile } : {}),
            });
            outcomes.push({
              transactionId: item.transactionId,
              status: "updated",
              changes: {
                ...(categoryId !== undefined ? { categoryId } : {}),
                ...(item.type !== undefined ? { type: item.type ?? undefined } : {}),
                ...(reconcile !== undefined ? { reviewed: reconcile } : {}),
              },
            });
          } catch (error) {
            outcomes.push({
              transactionId: item.transactionId,
              status: "skipped",
              reason: error instanceof Error ? error.message : "Could not update transaction.",
            });
          }
        }
        return outcomes;
      });
      if (!result.ok) return { status: "error" as const, error: result.error };
      const updated = result.data.filter((row) => row.status === "updated").length;
      const skipped = result.data.length - updated;
      return {
        status: skipped > 0 ? "partial" as const : "ok" as const,
        updated,
        skipped,
        results: result.data,
      };
    },
  }),

  mark_finance_transactions_reviewed: defineTool({
    deferred: true,
    approval: {
      request: once(),
      prompt: ({ input }) =>
        `Update reviewed state for ${input.batches.length} account batch(es)?`,
    },
    description:
      "Mark transactions reviewed (or unreviewed) in bulk by account. " +
      "Uses the same safety checks as the Finances reconcile flow.",
    inputSchema: z.object({
      batches: z.array(reviewBatchSchema).min(1).max(50),
    }),
    async execute(input, ctx) {
      if (isPlanMode()) return planModeBlocked("mark_finance_transactions_reviewed");
      const result = await withFinanceUserWrite(ctx.session.auth.current, async () => {
        const outcomes: Array<{
          accountId: string;
          status: "updated" | "skipped";
          reason?: string;
          requested: number;
          updated?: number;
          skipped?: number;
          reasons?: Record<string, number>;
          skippedRows?: Array<{ id: string; reason: string }>;
        }> = [];
        for (const batch of input.batches) {
          try {
            const payload = await reconcileAccountTransactionsLite(
              batch.accountId,
              batch.transactionIds,
              batch.reviewed !== false,
            );
            outcomes.push({
              accountId: batch.accountId,
              status: "updated",
              requested: batch.transactionIds.length,
              updated: payload.updated,
              skipped: payload.skipped,
              reasons: payload.reasons,
              skippedRows: payload.skippedRows,
            });
          } catch (error) {
            outcomes.push({
              accountId: batch.accountId,
              status: "skipped",
              requested: batch.transactionIds.length,
              reason: error instanceof Error ? error.message : "Could not update review state.",
            });
          }
        }
        return outcomes;
      });
      if (!result.ok) return { status: "error" as const, error: result.error };
      const updatedBatches = result.data.filter((row) => row.status === "updated").length;
      const skippedBatches = result.data.length - updatedBatches;
      return {
        status: skippedBatches > 0 ? "partial" as const : "ok" as const,
        updatedBatches,
        skippedBatches,
        results: result.data,
      };
    },
  }),

  resolve_finance_duplicate_review: defineTool({
    deferred: true,
    approval: {
      request: once(),
      prompt: ({ input }) =>
        `Resolve ${input.items.length} duplicate review item(s)?`,
    },
    description:
      "Resolve duplicate-related bank review items in batch. " +
      "Supports Plaid review actions and classification-review actions by id.",
    inputSchema: z.object({
      items: z.array(duplicateResolutionSchema).min(1).max(200),
    }),
    async execute(input, ctx) {
      if (isPlanMode()) return planModeBlocked("resolve_finance_duplicate_review");
      const result = await withFinanceUserWrite(ctx.session.auth.current, async () => {
        const outcomes: Array<{
          reviewId: string;
          source: "plaid" | "classification";
          action: string;
          status: "resolved" | "skipped";
          reason?: string;
        }> = [];
        for (const item of input.items) {
          try {
            if (item.source === "plaid") {
              const ok = await resolvePlaidReview(item.reviewId, item.action);
              if (!ok) {
                outcomes.push({
                  reviewId: item.reviewId,
                  source: item.source,
                  action: item.action,
                  status: "skipped",
                  reason: "Review no longer available.",
                });
                continue;
              }
            } else {
              await resolveClassificationReview(
                item.reviewId,
                item.action,
                item.categoryId ?? undefined,
              );
            }
            outcomes.push({
              reviewId: item.reviewId,
              source: item.source,
              action: item.action,
              status: "resolved",
            });
          } catch (error) {
            const reason = error instanceof ReviewConflict
              ? error.message
              : error instanceof Error
                ? error.message
                : "Could not resolve duplicate review.";
            outcomes.push({
              reviewId: item.reviewId,
              source: item.source,
              action: item.action,
              status: "skipped",
              reason,
            });
          }
        }
        return outcomes;
      });
      if (!result.ok) return { status: "error" as const, error: result.error };
      const resolved = result.data.filter((row) => row.status === "resolved").length;
      const skipped = result.data.length - resolved;
      return {
        status: skipped > 0 ? "partial" as const : "ok" as const,
        resolved,
        skipped,
        results: result.data,
      };
    },
  }),
};

export default defineDynamic(() => tools);
