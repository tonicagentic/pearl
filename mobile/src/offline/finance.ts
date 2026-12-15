import { randomUUID } from "expo-crypto";
import type { QueryClient, QueryKey } from "@tanstack/react-query";
import { financeChange, financeTarget, type FinanceChange, type FinanceOp, type FinanceWrite } from "@/lib/finance/manual-change";
import { formatReportMoney as money, sumMoney } from "@/lib/finance/report-policy";
import type { FinancesTransaction as Row, FinancesTransactionsPayload, TaxSummaryPayload } from "../finances-client";
import { invalidateFinanceQueries } from "../finance-invalidation";
import { authedJson } from "../http";
import { enqueueAction, queuedActions, registerAction, replaceReference } from "./actions";
import { currentStore, getLocal, hasStore, listLocal, putLocal, removeLocal, transaction } from "./store";
import { applyFinanceChange, categories, type FinanceBook } from "./finance-book";
import { filterHistory, localIncome, localPlan, localSpend, ordered, posted } from "./finance-reports";

const endpoint = "/api/v1/finances/offline";
const BOOK = "finance:book";
const HISTORY = "finance:history";
const STAGING = "finance:staging";
const ACK = "finance:accepted:";
const WRITE = "finance:write";
type Manifest = { stamp: string; count: number; cursor: string | null };
type Pending = Omit<FinanceWrite, "mutationId"> & { original?: Row };
type Answer = { id: string; version: string };
type BookView = { book: FinanceBook; rows: Map<string, Row>; pending: boolean };
const pageKey = (stamp: string, index: number) => `finance:page:${stamp}:${index}`;

function pendingWrites() {
  return queuedActions().flatMap(({ op, queueId, attempts, failure }) => op.kind === "registered" && op.action === WRITE
    ? [{ entity: op.entity, mutationId: queueId, uncertain: attempts > 0 && !failure, ...op.payload as Pending }] : []);
}

export function financeStamp() {
  return `${currentStore()?.scope ?? ""}:${getLocal<number>("finance:revision") ?? 0}/${pendingWrites().map(p => p.mutationId).join(",")}`;
}
function publish() {
  putLocal("finance:revision", (getLocal<number>("finance:revision") ?? 0) + 1);
}

function readRows() {
  const manifest = getLocal<Manifest>(HISTORY);
  const rows = new Map<string, Row>();
  if (!manifest) return rows;
  for (let i = 0; i < manifest.count; i++) {
    const page = getLocal<Row[]>(pageKey(manifest.stamp, i));
    if (!page) throw new Error("Incomplete finance history. Refresh to download it again.");
    for (const row of page) rows.set(row.id, row);
  }
  for (const { value } of listLocal<{ id: string; row?: Row }>(ACK)) {
    if (value.row) rows.set(value.id, value.row);
    else rows.delete(value.id);
  }
  return rows;
}

// A new projection is built from the confirmed base plus the ordered outbox.
// The outbox doubles as an immutable journal: discarding a rejected edit
// immediately restores the server version without inverse arithmetic.
function project(book: FinanceBook, rows: Map<string, Row>, pending: ReturnType<typeof pendingWrites>): BookView {
  const mapped = new Map<string, string>();
  for (let item of pending) {
    for (const [from, to] of mapped) item = replaceReference(item, from, to);
    const { change, original, mutationId } = item;
    const accepted = getLocal<Answer>(`finance:receipt:${mutationId}`);
    if (accepted) {
      const temp = temporaryId(change);
      if (temp) mapped.set(temp, accepted.id);
      continue;
    }
    if (original && !rows.has(original.id)) rows.set(original.id, original);
    try {
      applyFinanceChange(book, rows, change);
    } catch {
      // A discarded parent or remotely removed target can no longer be
      // projected. Leave its dependent edit intact for the outbox conflict UI.
      continue;
    }
    const row = rows.get(change.id);
    if (row) row.localPending = true;
  }
  return { book, rows, pending: pending.length > 0 };
}

export function financeReady() {
  return hasStore() && !!getLocal<Manifest>(HISTORY);
}

export function financeId(id: string) {
  return id.startsWith("temp:") ? getLocal<string>(`finance:id:${id}`) ?? id : id;
}

function temporaryId(change: FinanceChange) {
  const id = change.op === "form.edit" && change.data.action === "add" ? change.data.lineId : change.id;
  return id?.startsWith("temp:") ? id : undefined;
}

export function saveFinance(op: FinanceOp, data: unknown, recordId?: string, original?: Row, baseVersion?: string) {
  const id = recordId ? financeId(recordId) : `temp:${randomUUID()}`;
  const parsed = financeChange.safeParse({ op, id, data });
  if (!parsed.success) throw new Error(`Check ${String(parsed.error.issues[0].path.at(-1) ?? "this edit")} and try again.`);
  return transaction(() => {
    const book = getLocal<FinanceBook>(BOOK);
    if (!book || !financeReady()) throw new Error("Finish downloading finances before editing.");
    const change = parsed.data;
    const target = financeTarget(change);
    const key = `${target.kind}:${target.id}`;
    const entity = `finance:${key}`;
    const pending = pendingWrites();
    const previous = pending.filter(p => p.entity === entity).at(-1)?.mutationId;
    const rows = target.kind === "transaction" || pending.some(p => p.change.op.startsWith("transaction."))
      ? readRows() : new Map<string, Row>();
    if (original && !previous) rows.set(id, { ...original, id });
    const view = project(book, rows, pending);
    const version = baseVersion ?? (target.kind === "transaction" ? rows.get(id)?.revision
      : target.kind === "tax" ? book.inputs[Number(target.id)]?.revision : book.versions[key]);
    if (!previous && !version && (!op.endsWith(".create") || target.kind === "rules")) {
      throw new Error("Refresh this financial record before editing.");
    }
    const payload: Pending = { change, version, previous, original };
    applyFinanceChange(book, rows, change);
    const row = rows.get(id);
    if (row) row.localPending = true;
    const mutationId = enqueueAction(WRITE, entity, payload);
    // The data for this overlay and the action commit in one SQLite transaction.
    putLocal(`finance:journal:${mutationId}`, { id, key, op });
    publish();
    return { ...view, id, row, mutationId };
  });
}

registerAction<Pending>(WRITE, async (payload, mutationId, client) => {
  const scope = currentStore();
  if (!scope) throw new Error("Unlock finances before syncing.");
  const { change, version, previous, original } = payload;
  const key = `finance:receipt:${mutationId}`;
  const prior = getLocal<Answer>(key);
  const result = prior ?? await authedJson<Answer>(endpoint, {
    method: "POST", json: { change, version, previous, mutationId },
  });
  if (scope !== currentStore()) return;
  if (!result.id || !result.version) throw new Error("Missing financial edit receipt.");
  const tempId = temporaryId(change);
  const replacement = tempId && tempId !== result.id ? { tempId, serverId: result.id } : undefined;
  if (prior) return replacement;
  transaction(() => {
    const book = getLocal<FinanceBook>(BOOK);
    if (!book) throw new Error("Missing saved finances.");
    const confirmed = replacement ? replaceReference(change, replacement.tempId, replacement.serverId) : change;
    const target = financeTarget(confirmed);
    const rows = new Map<string, Row>();
    if (target.kind === "transaction" && change.op !== "transaction.create") {
      const before = original ?? readRows().get(result.id);
      if (before) rows.set(result.id, { ...before, id: result.id });
    }
    applyFinanceChange(book, rows, confirmed);
    book.versions[`${target.kind}:${target.id}`] = result.version;
    if (confirmed.op === "tax.edit") book.inputs[confirmed.data.year].revision = result.version;
    if (confirmed.op === "form.edit" || confirmed.op === "form.create") {
      const doc = book.forms[confirmed.data.year].documents.find(d => d.id === confirmed.id);
      if (doc) doc.revision = Number(result.version);
    }
    if (target.kind === "transaction") {
      const row = rows.get(result.id);
      if (row) { row.revision = result.version; row.localPending = false; }
      putLocal(ACK + result.id, { id: result.id, row });
    }
    if (replacement) putLocal(`finance:id:${replacement.tempId}`, replacement.serverId);
    putLocal(BOOK, book);
    putLocal(key, result);
    removeLocal(`finance:journal:${mutationId}`);
    publish();
  });
  void invalidateFinanceQueries(client);
  return replacement;
});

const cache = new WeakMap<object, { stamp: string; view: BookView; rows: Row[] }>();
function currentView() {
  const scope = currentStore();
  if (!scope || !financeReady()) return;
  const stamp = financeStamp();
  let state = cache.get(scope);
  if (state?.stamp === stamp) return state;
  const book = getLocal<FinanceBook>(BOOK);
  if (!book) return;
  const view = project(book, readRows(), pendingWrites());
  const lookup = new Map(categories(book).map(c => [c.id, c]));
  const bills = new Map(book.bills.map(b => [b.id, b]));
  const merchants = new Map(book.merchants.map(m => [m.id, m]));
  const contacts = new Map(book.contacts.map(c => [c.id, c]));
  for (const row of view.rows.values()) {
    if (row.category) row.category = lookup.get(row.category.id) ?? row.category;
    if (row.billId) row.bill = bills.get(row.billId) ?? null;
    if (row.merchant) row.merchant = merchants.get(row.merchant.id) ?? null;
    if (row.contact) row.contact = contacts.get(row.contact.id) ?? null;
  }
  state = { stamp, view, rows: ordered([...view.rows.values()]) };
  cache.set(scope, state);
  return state;
}

export function localTransactions(params: URLSearchParams, all = false): FinancesTransactionsPayload | undefined {
  const state = currentView();
  if (!state) return;
  const { book } = state.view;
  const items = filterHistory(state.rows, params, book.accounts.accounts);
  const limit = Number(params.get("limit") ?? 50);
  return { items: all ? items : items.slice(0, limit), nextCursor: null, filterOptions: {
    accounts: book.accounts.accounts, categories: categories(book),
    bills: book.bills.filter(b => b.isActive).map(b => ({ id: b.id, name: b.name, categoryId: b.category.id })),
  } };
}

export function localFinanceQuery(key: QueryKey): unknown {
  const [name, a, b, c, d] = key;
  const state = currentView();
  if (!state) return;
  const { book } = state.view;
  const { rows } = state;
  const id = typeof a === "string" ? financeId(a) : "";
  const options = () => categories(book).filter(cat => cat.groupKind === "lifestyle").map(cat =>
    ({ id: cat.id, label: `${cat.groupName} · ${cat.name}` }));
  switch (name) {
    case "finances-accounts": return book.accounts;
    case "finances-transactions": return localTransactions(new URLSearchParams(String(a)));
    case "finances-income": return localIncome(rows, Number(a), undefined, b as { accountId?: string; entityId?: string });
    case "finances":
      if (a === "income-month") return c ? localIncome(rows, Number(b), Number(c), d as { accountId?: string; entityId?: string }) : undefined;
      return localSpend(rows, book.bills, options(), Number(a), Number(b), c === "all" ? undefined : c as string, d as string);
    case "finances-bills": return { bills: book.bills.filter(item => item.isActive), categoryOptions: options() };
    case "finances-categories": {
      const now = new Date(), year = now.getFullYear(), month = now.getMonth() + 1;
      const actual = new Map<string, number>();
      const prefix = `${year}-${String(month).padStart(2, "0")}`;
      for (const r of rows) if (r.category && r.date.startsWith(prefix) && posted(r)) {
        actual.set(r.category.id, sumMoney([actual.get(r.category.id) ?? 0, r.amount]));
      }
      return { period: { year, month }, groups: book.groups.map(group => ({ ...group,
        categories: group.categories.map(cat => ({ ...cat, monthActualLabel: money(actual.get(cat.id) ?? 0) })) })) };
    }
    case "finances-contacts": return { contacts: book.contacts };
    case "finances-merchants": return { merchants: book.merchants };
    case "finances-bank-rules": return { rules: book.rules };
    case "finances-entities": return id ? { youId: book.entities.youId, entity: book.entities.entities.find(e => e.id === id) ?? null } : book.entities;
    case "finances-homes": return id ? book.home[id] : { homes: book.homes };
    case "finances-vehicles": return id ? book.vehicle[id] : { vehicles: book.vehicles };
    case "finances-health": return book.health;
    case "finances-tax-profile": return book.profile;
    case "finances-tax-inputs": return book.inputs[Number(a)];
    case "finances-tax-documents": return book.forms?.[Number(a)];
    case "finances-tax-payments": return book.payments[Number(a)];
    case "finances-plan-summary":
      if (book.plan?.year !== a || book.plan?.month !== b || !book.plan) return;
      return localPlan(JSON.parse(JSON.stringify(book.plan)), localSpend(rows, book.bills, options(), Number(a), Number(b)));
    default: return getLocal<{ data: unknown }>(`finance:read:${JSON.stringify(key)}`)?.data;
  }
}

type Get = <T>(path: string) => Promise<T>;
function dropPages(manifest?: Manifest) {
  if (manifest) for (let i = 0; i < manifest.count; i++) removeLocal(pageKey(manifest.stamp, i));
}

async function downloadHistory(stamp: string, get: Get, check: () => void): Promise<Manifest> {
  const current = getLocal<Manifest>(HISTORY);
  let stage = getLocal<Manifest>(STAGING);
  if (stage && stage.stamp !== stamp) {
    transaction(() => { dropPages(stage); removeLocal(STAGING); });
    stage = undefined;
  }
  if (current?.stamp === stamp) return current;
  let manifest = stage ?? { stamp, cursor: null, count: 0 };
  while (!manifest.count || manifest.cursor) {
    const suffix = manifest.cursor ? `&cursor=${encodeURIComponent(manifest.cursor)}` : "";
    const page = await get<FinancesTransactionsPayload>(`finances/offline?history=1${suffix}`);
    check();
    if (!Array.isArray(page.items) || page.items.some(r => !r.revision || !r.account) ||
      (page.hasMore && !page.nextCursor) || (page.nextCursor && (!page.items.length || page.nextCursor === manifest.cursor))) {
      throw new Error("Incomplete finance history.");
    }
    transaction(() => {
      putLocal(pageKey(stamp, manifest.count), page.items);
      manifest = { stamp, count: manifest.count + 1, cursor: page.nextCursor };
      putLocal(STAGING, manifest);
    });
  }
  if ((await get<{ stamp: string }>("finances/offline?stamp=1")).stamp !== stamp) {
    throw new Error("Financial history changed during download.");
  }
  return manifest;
}

async function downloadBook(versions: FinanceBook["versions"], get: Get): Promise<FinanceBook> {
  const accounts = await get<FinanceBook["accounts"]>("accounts");
  const { groups } = await get<{ groups: FinanceBook["groups"] }>("categories");
  const entities = await get<FinanceBook["entities"]>("entities");
  const { bills } = await get<{ bills: FinanceBook["bills"] }>("bills?includeInactive=1");
  const { contacts } = await get<{ contacts: FinanceBook["contacts"] }>("finances/contacts");
  const { merchants } = await get<{ merchants: FinanceBook["merchants"] }>("finances/merchants");
  const { rules } = await get<{ rules: FinanceBook["rules"] }>("finances/bank-rules");
  const { homes } = await get<{ homes: FinanceBook["homes"] }>("homes");
  const { vehicles } = await get<{ vehicles: FinanceBook["vehicles"] }>("vehicles");
  const book: FinanceBook = { versions, accounts, entities, groups, bills, contacts, merchants, rules, homes, vehicles,
    home: {}, vehicle: {}, inputs: {}, payments: {}, forms: {} };
  // Reading categories seeds the default chart for a new user. Fetch the
  // resulting revisions without replacing tokens on already downloaded rows.
  if (groups.some(g => !versions[`group:${g.id}`])) {
    const seeded = await get<{ versions: FinanceBook["versions"] }>("finances/offline");
    for (const [key, value] of Object.entries(seeded.versions)) {
      if (key.startsWith("group:") || key.startsWith("category:")) versions[key] ??= value;
    }
  }
  for (const row of homes) book.home[row.id] = await get(`homes/${encodeURIComponent(row.id)}`);
  for (const row of vehicles) book.vehicle[row.id] = await get(`vehicles/${encodeURIComponent(row.id)}`);
  return book;
}

export async function syncFinance(signal: AbortSignal, client?: QueryClient): Promise<void> {
  const scope = currentStore();
  if (!scope || signal.aborted) return;
  let revision = getLocal("finance:revision");
  // A transport failure may have happened *after* commit. Until the outbox
  // retries that exact mutation ID, a new base could include the write and
  // the optimistic journal would apply it a second time.
  const checkReceipts = () => {
    if (pendingWrites().some(p => p.uncertain && !getLocal(`finance:receipt:${p.mutationId}`))) {
      throw new Error("Waiting for confirmation of a financial edit.");
    }
  };
  checkReceipts();
  const check = () => {
    if (signal.aborted || scope !== currentStore()) throw new Error("Finance download stopped.");
    if (getLocal("finance:revision") !== revision) throw new Error("A newer edit arrived; refresh finances.");
  };
  const get: Get = async <T>(path: string) => {
    check();
    const result = await authedJson<T>(`/api/v1/${path}`, { signal });
    check();
    return result;
  };
  const { versions, stamp } = await get<{ versions: FinanceBook["versions"]; stamp: string }>("finances/offline");
  check();
  if (!versions || !stamp) throw new Error("Missing finance revisions.");
  const [book, manifest] = await Promise.all([downloadBook(versions, get), downloadHistory(stamp, get, check)]);
  check();
  checkReceipts();
  const prior = getLocal<FinanceBook>(BOOK);
  // Keep the last complete optional sections until their own reads succeed.
  if (prior) Object.assign(book, { profile: prior.profile, plan: prior.plan, health: prior.health,
    inputs: prior.inputs, payments: prior.payments, forms: prior.forms ?? {} });
  // A failed refresh must not authorize overwriting a newer server value
  // using the last download's stale form and the new download's version.
  book.versions = { ...versions };
  const deferred = /^(health|goal|future|profile|payment):/;
  for (const key of Object.keys(book.versions)) if (deferred.test(key)) delete book.versions[key];
  for (const [key, value] of Object.entries(prior?.versions ?? {})) {
    if (deferred.test(key)) book.versions[key] = value;
  }
  transaction(() => {
    const old = getLocal<Manifest>(HISTORY);
    if (old?.stamp !== stamp) dropPages(old);
    putLocal(HISTORY, manifest);
    removeLocal(STAGING);
    for (const { key } of listLocal(ACK)) removeLocal(key);
    const pending = new Set(pendingWrites().map(p => p.mutationId));
    for (const prefix of ["finance:receipt:", "finance:journal:"]) {
      for (const { key } of listLocal(prefix)) if (!pending.has(key.slice(prefix.length))) removeLocal(key);
    }
    putLocal(BOOK, book);
    publish();
    revision = getLocal("finance:revision");
  });

  const now = new Date(), year = now.getFullYear(), month = now.getMonth() + 1;
  const update = (apply: (current: FinanceBook) => void, kinds: string[] = []) => {
    check();
    checkReceipts();
    transaction(() => {
      const current = getLocal<FinanceBook>(BOOK)!;
      apply(current);
      for (const [key, value] of Object.entries(versions)) {
        if (kinds.includes(key.split(":")[0])) current.versions[key] = value;
      }
      putLocal(BOOK, current);
      publish();
      revision = getLocal("finance:revision");
    });
  };
  const saveRead = (key: QueryKey, data: unknown) => {
    check();
    putLocal(`finance:read:${JSON.stringify(key)}`, { data });
    client?.setQueryData(key, data);
  };
  const sections = await Promise.allSettled([
    (async () => {
      const profile = await get<{ profile: FinanceBook["profile"] }>("tax/profile");
      update(b => { b.profile = profile.profile; }, ["profile"]);
      const { years } = await get<{ years: number[] }>("tax/years");
      let failure: unknown;
      for (const y of new Set([year, year - 1, ...years])) {
        const parts = await Promise.allSettled([
          get<FinanceBook["inputs"][number]>(`tax/year-setup?year=${y}`).then(inputs => {
            if (inputs.year !== y || !inputs.revision) throw new Error("Incomplete tax inputs.");
            update(b => { b.inputs[y] = inputs; });
          }),
          get<FinanceBook["payments"][number]>(`tax/events?year=${y}`).then(payments => update(b => {
            b.payments[y] = payments;
            for (const p of payments.payments) {
              const key = `payment:${p.id}`;
              if (versions[key]) b.versions[key] = versions[key];
            }
          })),
          get<FinanceBook["forms"][number]>(`tax/documents?year=${y}`).then(forms => update(b => { b.forms[y] = forms; })),
          get<TaxSummaryPayload>(`tax/summary?year=${y}`).then(summary => saveRead(["finances-tax-summary", y], summary)),
        ]);
        check();
        for (const part of parts) if (part.status === "rejected") failure ??= part.reason;
      }
      if (failure) throw failure;
    })(),
    (async () => {
      const health = await get<FinanceBook["health"]>("health");
      update(b => { b.health = health; }, ["health"]);
      const plan = await get<FinanceBook["plan"]>(`finances/plan-summary?year=${year}&month=${month}`);
      update(b => { b.plan = plan; }, ["goal", "future"]);
    })(),
    (async () => {
      let failure: unknown;
      for (const account of [...book.accounts.accounts, ...book.accounts.archivedAccounts ?? []]) {
        const path = `accounts/${encodeURIComponent(account.id)}/statements`;
        try {
          const list = await get<{ statements: { id: string }[] }>(path);
          saveRead(["finances-statements", account.id], list);
          for (const item of list.statements) {
            try {
              saveRead(["finances-statements", account.id, item.id], await get(`${path}?statementId=${encodeURIComponent(item.id)}`));
            } catch (error) { check(); failure ??= error; }
          }
        } catch (error) {
          check();
          failure ??= error;
        }
      }
      if (failure) throw failure;
    })(),
  ]);
  check();
  publish();
  const failed = sections.find(s => s.status === "rejected");
  if (failed?.status === "rejected") throw failed.reason;
}
