import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { after, test } from "node:test";

const fixture = `data:text/javascript,${encodeURIComponent(`
  const state = {
    groups: [
      {
        id: "g-inbox",
        name: "Inbox",
        slug: "inbox",
        kind: "inbox",
        categories: [{ id: "c-uncat", name: "Uncategorized", slug: "uncategorized", isArchived: false }],
      },
      {
        id: "g-subscriptions",
        name: "Subscriptions",
        slug: "subscriptions",
        kind: "lifestyle",
        categories: [{ id: "c-soft", name: "Personal software", slug: "personal-software", isArchived: false }],
      },
    ],
    createdGroups: 0,
    createdCategories: 0,
    patchedGroups: [],
    patchedCategories: [],
  };

  const nextId = (prefix, n) => prefix + "-" + String(n + 1);
  const findGroup = (id) => state.groups.find((g) => g.id === id) ?? null;
  const findCategory = (id) => {
    for (const group of state.groups) {
      const cat = group.categories.find((c) => c.id === id);
      if (cat) return { ...cat, groupId: group.id };
    }
    return null;
  };

  export const withFinanceUserWrite = async (_auth, write) =>
    ({ ok: true, data: await write("synthetic-user") });

  export const ensureDefaultChartOfAccounts = async () => ({ createdGroups: 0, createdCategories: 0 });

  export const prisma = {
    categoryGroup: {
      findMany: async () => state.groups
        .filter((g) => g.kind === "lifestyle" || g.kind === "cash_only")
        .map((g) => ({
          id: g.id,
          name: g.name,
          slug: g.slug,
          kind: g.kind,
          sortOrder: 0,
          categories: g.categories
            .filter((c) => !c.isArchived)
            .map((c) => ({
              id: c.id,
              name: c.name,
              slug: c.slug,
              code: null,
              sortOrder: 0,
            })),
        })),
      findFirst: async () => ({ sortOrder: 0 }),
      create: async ({ data }) => {
        state.createdGroups += 1;
        const id = nextId("g", state.createdGroups);
        state.groups.push({
          id,
          name: data.name,
          slug: data.slug,
          kind: data.kind,
          code: data.code,
          categories: [],
        });
        return { id };
      },
      findUnique: async ({ where }) => {
        const group = findGroup(where.id);
        return group ? { id: group.id, slug: group.slug } : null;
      },
      update: async ({ where, data }) => {
        const group = findGroup(where.id);
        if (!group) throw new Error("Category group not found.");
        if (data.name !== undefined) group.name = data.name;
        if (data.code !== undefined) group.code = data.code;
        state.patchedGroups.push({ id: where.id, input: data });
        return { id: where.id };
      },
    },
    category: {
      findMany: async () => [],
      findFirst: async () => ({ sortOrder: 0 }),
      create: async ({ data }) => {
        const group = findGroup(data.groupId);
        if (!group) throw new Error("Category group not found.");
        state.createdCategories += 1;
        const id = nextId("c", state.createdCategories);
        group.categories.push({
          id,
          name: data.name,
          slug: data.slug,
          isArchived: false,
        });
        return { id };
      },
      findUnique: async ({ where }) => {
        const category = findCategory(where.id);
        return category ? { id: category.id, slug: category.slug } : null;
      },
      update: async ({ where, data }) => {
        const category = findCategory(where.id);
        if (!category) throw new Error("Category not found.");
        const group = findGroup(category.groupId);
        if (!group) throw new Error("Category group not found.");
        const row = group.categories.find((c) => c.id === where.id);
        if (!row) throw new Error("Category not found.");
        if (data.name !== undefined) row.name = data.name;
        if (data.isArchived !== undefined) row.isArchived = data.isArchived;
        state.patchedCategories.push({ id: where.id, input: data });
        return { id: where.id };
      },
    },
  };

  export const isPlanMode = () => false;
  export const planModeBlocked = (toolName) => ({ error: "blocked: " + toolName });
  export { state };
`)}`;

const mocked = new Set([
  "@/lib/finance/default-chart",
  "@/lib/finance/prisma",
  "../lib/finance-tool-helpers.ts",
  "../lib/turn-context.ts",
]);

const hooks = registerHooks({
  resolve(name, context, next) {
    if (mocked.has(name)) return { shortCircuit: true, url: fixture };
    return next(name, context);
  },
});

after(() => hooks.deregister());

const { state } = await import(fixture);

test("chart-of-accounts write tools update allowed rows and skip protected ones", async () => {
  const dynamic = Symbol.for("eve.dynamic");
  const writeTools = (await import("../agent/tools/write_finance_chart_of_accounts.ts")).default;
  const tools = await writeTools[dynamic]();
  const ctx = { session: { auth: { current: {} } } };

  const read = await tools.read_finance_chart_of_accounts.execute({}, ctx);
  assert.equal(read.status, "ok");
  assert.equal(read.groups.length, 1);

  const update = await tools.update_finance_chart_of_accounts.execute({
    operations: [
      { op: "create_group", name: "Business expenses", kind: "lifestyle", slug: "business-expenses" },
      { op: "create_category", groupId: "g-subscriptions", name: "Development tools", slug: "business-development-tools" },
      { op: "update_category", categoryId: "c-soft", name: "Personal software and services" },
      { op: "update_category", categoryId: "c-uncat", name: "Never rename this" },
      { op: "update_group", groupId: "g-inbox", name: "Inbox renamed" },
    ],
  }, ctx);

  assert.equal(update.status, "partial");
  assert.equal(update.updated, 3);
  assert.equal(update.skipped, 2);
  assert.equal(state.createdGroups, 1);
  assert.equal(state.createdCategories, 1);
  assert.equal(state.patchedCategories.length, 1);
  assert.equal(state.patchedGroups.length, 0);

  const protectedCategory = update.results.find((row: { id?: string }) => row.id === "c-uncat");
  assert.match(protectedCategory?.reason ?? "", /protected/i);
  const protectedGroup = update.results.find((row: { id?: string }) => row.id === "g-inbox");
  assert.match(protectedGroup?.reason ?? "", /protected/i);
});
