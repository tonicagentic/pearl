import { defineDynamic, defineTool } from "eve/tools";
import { once } from "eve/tools/approval";
import { z } from "zod";

import { ensureDefaultChartOfAccounts } from "@/lib/finance/default-chart";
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

function slugify(name: string) {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "");
}

async function buildChartOfAccountsPayload() {
  await ensureDefaultChartOfAccounts();
  const groups = await prisma.categoryGroup.findMany({
    where: { kind: { in: ["lifestyle", "cash_only"] } },
    orderBy: { sortOrder: "asc" },
    include: {
      categories: {
        where: { isArchived: false },
        orderBy: { sortOrder: "asc" },
      },
    },
  });
  return {
    period: { year: new Date().getFullYear(), month: new Date().getMonth() + 1 },
    groups: groups.map((g) => ({
      id: g.id,
      name: g.name,
      kind: g.kind,
      slug: g.slug,
      categories: g.categories.map((c) => ({
        id: c.id,
        name: c.name,
        slug: c.slug,
        code: c.code,
        sortOrder: c.sortOrder,
        monthActual: 0,
        monthActualLabel: "$0.00",
      })),
    })),
  };
}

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
    const maxSort = await prisma.categoryGroup.findFirst({
      where: { kind: { in: ["lifestyle", "cash_only"] } },
      orderBy: { sortOrder: "desc" },
      select: { sortOrder: true },
    });
    const created = await prisma.categoryGroup.create({
      data: {
        name: operation.name.trim(),
        kind: operation.kind === "cash_only" ? "cash_only" : "lifestyle",
        slug: operation.slug?.trim() || slugify(operation.name),
        code: operation.code?.trim() || null,
        sortOrder: (maxSort?.sortOrder ?? 0) + 10,
      },
      select: { id: true },
    });
    return { op: operation.op, status: "updated", id: created.id };
  }

  if (operation.op === "update_group") {
    await assertGroupMutable(operation.groupId);
    const data: { name?: string; code?: string | null } = {};
    if (operation.name != null) data.name = operation.name.trim();
    if (operation.code != null) data.code = operation.code.trim();
    if (operation.clearCode) data.code = null;
    await prisma.categoryGroup.update({
      where: { id: operation.groupId },
      data,
    });
    return { op: operation.op, status: "updated", id: operation.groupId };
  }

  if (operation.op === "create_category") {
    await assertGroupMutable(operation.groupId);
    const maxSort = await prisma.category.findFirst({
      where: { groupId: operation.groupId },
      orderBy: { sortOrder: "desc" },
      select: { sortOrder: true },
    });
    const created = await prisma.category.create({
      data: {
        name: operation.name.trim(),
        groupId: operation.groupId,
        slug: operation.slug?.trim() || slugify(operation.name),
        sortOrder: (maxSort?.sortOrder ?? 0) + 1,
      },
      select: { id: true },
    });
    return { op: operation.op, status: "updated", id: created.id };
  }

  await assertCategoryMutable(operation.categoryId);
  await prisma.category.update({
    where: { id: operation.categoryId },
    data: {
      ...(operation.name != null ? { name: operation.name.trim() } : {}),
      ...(operation.isArchived != null ? { isArchived: operation.isArchived } : {}),
    },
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
        async () => buildChartOfAccountsPayload(),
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

        const payload = await buildChartOfAccountsPayload();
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
