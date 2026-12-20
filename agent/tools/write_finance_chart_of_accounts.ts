import { defineDynamic, defineTool } from "eve/tools";
import { once } from "eve/tools/approval";
import { z } from "zod";

import {
  buildCategoriesPayload,
  createCategoryGroupRecord,
  createCategoryRecord,
  patchCategoryGroupRecord,
  patchCategoryRecord,
} from "@/lib/finance/api-v1-ledger";
import { prisma } from "@/lib/finance/prisma";

import { withFinanceUserWrite } from "../lib/finance-tool-helpers.ts";
import { isPlanMode, planModeBlocked } from "../lib/turn-context.ts";

const PROTECTED_CATEGORY_SLUGS = new Set([
  "uncategorized",
  "transfers",
  "credit-card-payments",
]);

const PROTECTED_GROUP_SLUGS = new Set(["inbox"]);

const operationSchema = z.discriminatedUnion("op", [
  z.object({
    op: z.literal("create_group"),
    name: z.string().min(1),
    kind: z.enum(["lifestyle", "cash_only"]).nullish(),
    slug: z.string().min(1).nullish(),
    code: z.string().min(1).nullish(),
  }),
  z.object({
    op: z.literal("update_group"),
    groupId: z.string().min(1),
    name: z.string().min(1).nullish(),
    code: z.string().min(1).nullish(),
    clearCode: z.boolean().nullish(),
  }).superRefine((value, issue) => {
    if (!value.name && !value.code && !value.clearCode) {
      issue.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["groupId"],
        message: "Provide at least one update for update_group.",
      });
    }
    if (value.code && value.clearCode) {
      issue.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["code"],
        message: "Set either code or clearCode, not both.",
      });
    }
  }),
  z.object({
    op: z.literal("create_category"),
    groupId: z.string().min(1),
    name: z.string().min(1),
    slug: z.string().min(1).nullish(),
  }),
  z.object({
    op: z.literal("update_category"),
    categoryId: z.string().min(1),
    name: z.string().min(1).nullish(),
    isArchived: z.boolean().nullish(),
  }).superRefine((value, issue) => {
    if (value.name == null && value.isArchived == null) {
      issue.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["categoryId"],
        message: "Provide at least one update for update_category.",
      });
    }
  }),
]);

type ChartOp = z.infer<typeof operationSchema>;

async function assertGroupMutable(groupId: string) {
  const group = await prisma.categoryGroup.findUnique({
    where: { id: groupId },
    select: { id: true, slug: true },
  });
  if (!group) throw new Error("Category group not found.");
  if (PROTECTED_GROUP_SLUGS.has(group.slug)) {
    throw new Error(`Category group "${group.slug}" is protected.`);
  }
}

async function assertCategoryMutable(categoryId: string) {
  const category = await prisma.category.findUnique({
    where: { id: categoryId },
    select: { id: true, slug: true },
  });
  if (!category) throw new Error("Category not found.");
  if (PROTECTED_CATEGORY_SLUGS.has(category.slug)) {
    throw new Error(`Category "${category.slug}" is protected.`);
  }
}

async function applyOperation(operation: ChartOp): Promise<{
  op: ChartOp["op"];
  status: "updated";
  id: string;
}> {
  if (operation.op === "create_group") {
    const created = await createCategoryGroupRecord({
      name: operation.name,
      kind: operation.kind ?? undefined,
      slug: operation.slug ?? undefined,
      code: operation.code ?? undefined,
    });
    return { op: operation.op, status: "updated", id: created.id };
  }

  if (operation.op === "update_group") {
    await assertGroupMutable(operation.groupId);
    await patchCategoryGroupRecord(operation.groupId, {
      ...(operation.name != null ? { name: operation.name } : {}),
      ...(operation.code != null
        ? { code: operation.code }
        : operation.clearCode
          ? { code: null }
          : {}),
    });
    return { op: operation.op, status: "updated", id: operation.groupId };
  }

  if (operation.op === "create_category") {
    await assertGroupMutable(operation.groupId);
    const created = await createCategoryRecord({
      name: operation.name,
      groupId: operation.groupId,
      slug: operation.slug ?? undefined,
    });
    return { op: operation.op, status: "updated", id: created.id };
  }

  await assertCategoryMutable(operation.categoryId);
  await patchCategoryRecord(operation.categoryId, {
    ...(operation.name != null ? { name: operation.name } : {}),
    ...(operation.isArchived != null
      ? { isArchived: operation.isArchived }
      : {}),
  });
  return { op: operation.op, status: "updated", id: operation.categoryId };
}

const tools = {
  read_finance_chart_of_accounts: defineTool({
    deferred: true,
    description:
      "Read the current Pearl Finances chart of accounts groups and categories.",
    inputSchema: z.object({}),
    async execute(_input, ctx) {
      if (isPlanMode()) return planModeBlocked("read_finance_chart_of_accounts");
      const result = await withFinanceUserWrite(
        ctx.session.auth.current,
        async () => buildCategoriesPayload(),
      );
      if (!result.ok) return { status: "error" as const, error: result.error };
      return {
        status: "ok" as const,
        period: result.data.period,
        groups: result.data.groups,
      };
    },
  }),

  update_finance_chart_of_accounts: defineTool({
    deferred: true,
    approval: {
      request: once(),
      prompt: ({ input }) =>
        `Apply ${input.operations.length} chart-of-accounts change(s)?`,
    },
    description:
      "Safely update Pearl Finances chart of accounts in batch. " +
      "Supports creating groups/categories and updating names, code, or archive state " +
      "with protected-system-category safeguards.",
    inputSchema: z.object({
      operations: z.array(operationSchema).min(1).max(200),
    }),
    async execute(input, ctx) {
      if (isPlanMode()) return planModeBlocked("update_finance_chart_of_accounts");
      const result = await withFinanceUserWrite(ctx.session.auth.current, async () => {
        const outcomes: Array<{
          op: ChartOp["op"];
          id?: string;
          status: "updated" | "skipped";
          reason?: string;
        }> = [];

        for (const operation of input.operations) {
          try {
            const applied = await applyOperation(operation);
            outcomes.push({ ...applied });
          } catch (error) {
            outcomes.push({
              op: operation.op,
              id: "groupId" in operation
                ? operation.groupId
                : "categoryId" in operation
                  ? operation.categoryId
                  : undefined,
              status: "skipped",
              reason: error instanceof Error
                ? error.message
                : "Could not update chart of accounts.",
            });
          }
        }

        const payload = await buildCategoriesPayload();
        return { outcomes, payload };
      });

      if (!result.ok) return { status: "error" as const, error: result.error };

      const updated = result.data.outcomes.filter((row) => row.status === "updated").length;
      const skipped = result.data.outcomes.length - updated;
      return {
        status: skipped > 0 ? "partial" as const : "ok" as const,
        updated,
        skipped,
        results: result.data.outcomes,
        period: result.data.payload.period,
        groups: result.data.payload.groups,
      };
    },
  }),
};

export default defineDynamic(() => tools);
