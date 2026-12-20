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

  export const buildCategoriesPayload = async () => ({
    period: { year: 2026, month: 12 },
    groups: state.groups.map((g) => ({
      id: g.id,
      name: g.name,
      slug: g.slug,
      kind: g.kind,
      categories: g.categories
        .filter((c) => !c.isArchived)
        .map((c) => ({
          id: c.id,
          name: c.name,
          slug: c.slug,
          code: null,
          sortOrder: 0,
          monthActual: 0,
          monthActualLabel: "$0.00",
        })),
    })),
  });

  export const createCategoryGroupRecord = async (input) => {
    state.createdGroups += 1;
    const id = nextId("g", state.createdGroups);
    state.groups.push({
      id,
      name: input.name,
      slug: input.slug ?? input.name.toLowerCase().replace(/\\s+/g, "-"),
      kind: input.kind ?? "lifestyle",
      categories: [],
    });
    return { id };
  };

  export const patchCategoryGroupRecord = async (id, input) => {
    const group = findGroup(id);
    if (!group) throw new Error("Category group not found.");
    if (input.name !== undefined) group.name = input.name;
    if (input.code !== undefined) group.code = input.code;
    state.patchedGroups.push({ id, input });
    return { id };
  };

  export const createCategoryRecord = async (input) => {
    const group = findGroup(input.groupId);
    if (!group) throw new Error("Category group not found.");
    state.createdCategories += 1;
    const id = nextId("c", state.createdCategories);
    group.categories.push({
      id,
      name: input.name,
      slug: input.slug ?? input.name.toLowerCase().replace(/\\s+/g, "-"),
      isArchived: false,
    });
    return { id };
  };

  export const patchCategoryRecord = async (id, input) => {
    const category = findCategory(id);
    if (!category) throw new Error("Category not found.");
    const group = findGroup(category.groupId);
    if (!group) throw new Error("Category group not found.");
    const row = group.categories.find((c) => c.id === id);
    if (!row) throw new Error("Category not found.");
    if (input.name !== undefined) row.name = input.name;
    if (input.isArchived !== undefined) row.isArchived = input.isArchived;
    state.patchedCategories.push({ id, input });
    return { id };
  };

  export const prisma = {
    categoryGroup: {
      findUnique: async ({ where }) => {
        const group = findGroup(where.id);
        return group ? { id: group.id, slug: group.slug } : null;
      },
    },
    category: {
      findUnique: async ({ where }) => {
        const category = findCategory(where.id);
        return category ? { id: category.id, slug: category.slug } : null;
      },
    },
  };

  export const isPlanMode = () => false;
  export const planModeBlocked = (toolName) => ({ error: "blocked: " + toolName });
  export { state };
`)}`;

const mocked = new Set([
  "@/lib/finance/api-v1-ledger",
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
  assert.equal(read.groups.length, 2);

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
