import assert from "node:assert/strict";
import { test } from "node:test";
import { randomUUID } from "node:crypto";
import { registerHooks } from "node:module";
import { schema, withUserDb } from "../lib/finance/db/index.ts";
import { prisma } from "../lib/finance/prisma.ts";
import { commitDocument, reopenDocument } from "../lib/finance/tax/document-commit.ts";
import { createTaxDocumentFromUpload, runTaxDocumentExtract, uploadType } from "../lib/finance/tax/document-ingest.ts";
import { filingReview, reviewDocument } from "../lib/finance/tax/document-service.ts";
import { validateLine, type Fields } from "../lib/finance/tax/document-review.ts";
import { loadYearBindings } from "../lib/finance/tax/form-bindings/index.ts";
import { loadSpinePack, reconcileWorkpapers } from "../lib/finance/tax/form-specs/index.ts";
import { fillReturnPacket } from "../lib/finance/tax/pdf-fill.ts";
import { accountantWorkpapers } from "../lib/finance/tax/workpaper-export.ts";
import type { TaxComputation, WorkpaperLine } from "../lib/finance/tax/types.ts";
import { startFinancePostgres } from "./fixtures/finance-postgres.ts";

const year = 2025;
const entityId = "personal";
const user = "one";
const asUser = <T>(fn: () => Promise<T>) => withUserDb(user, fn);
const line: Fields = {
  label: "Wages", target: "activity", taxCharacter: "w2_wages", ssWages: 9900,
  medicareWages: 10100, amount: 10_000, proceeds: null, basis: null, date: null, term: null,
};
const profile = { residentState: "CO", residentLocality: null, withholdingFederalYtd: 800,
  withholdingStateYtd: 0, withholdingLocalYtd: 0 };

test("validate actual PDF/CSV data, W-2 boxes, jurisdictions and sale dates", () => {
  assert.equal(uploadType("a.PDF", Buffer.from("%PDF-2.0")), "application/pdf");
  assert.equal(uploadType("a.csv", Buffer.from("payer,income\nP,4")), "text/csv");
  assert.throws(() => uploadType("a.pdf", Buffer.from("not a pdf")));
  assert.throws(() => uploadType("a.csv", Buffer.from("%PDF-2.0")));
  assert.throws(() => uploadType("a.csv", Buffer.alloc(4_000_001)));
  const validate = (patch: Partial<Fields>) => validateLine({ ...line, ...patch }, year, profile, "individual");
  assert.throws(() => validate({ ssWages: null }), /boxes 3/);
  assert.throws(() => validate({ amount: 3.333 }));
  assert.throws(() => validateLine(line, year, profile, "disregarded"), /individual/);
  assert.throws(() => validate({ target: "withholding", taxCharacter: "NY" }), /jurisdiction/);
  assert.throws(() => validate({ taxCharacter: "federal" }), /income/);
  const sale = { target: "capital_gain", proceeds: 100, term: "short", taxCharacter: null } as const;
  assert.throws(() => validate(sale), /basis/);
  assert.throws(() => validate({ ...sale, basis: 0, date: "2026-01-01" }), /2025/);
  assert.throws(() => validate({ ...sale, basis: 0, date: "2025-02-30" }));
  validate({ ...sale, basis: 0 });
});

test("draft PDF packets fail closed for unverified years, missing/duplicate inputs and one-cent mismatches", async () => {
  const spine = loadSpinePack(year)!;
  const pack = { ...spine, lines: spine.lines.filter((rule) => rule.form === "Schedule C") };
  const row = (line: string, amountCents: number): WorkpaperLine =>
    ({ form: "Schedule C", jurisdiction: "federal", stepId: "test", line, label: "", amountCents });
  const rows = [row("7", 100), row("28", 0), row("29", 100), row("30", 0), row("31", 100)];
  assert.equal(reconcileWorkpapers(rows, pack).ok, true);
  assert.equal(reconcileWorkpapers(rows, spine).ok, false); // Missing carry to Schedule 1.
  for (const invalid of [[], [...rows, rows[0]!], rows.filter((r) => r.line !== "30"),
    [...rows.slice(0, 4), row("31", 101)]]) assert.equal(reconcileWorkpapers(invalid, pack).ok, false);
  for (const y of [2024, year, 2026, 2030]) {
    if (y !== year) {
      assert.equal(loadSpinePack(y), null);
      assert.equal(loadYearBindings(y), null);
    }
    const result = await fillReturnPacket({ computation: { year: y, workpapers: rows } as TaxComputation, filer: null });
    assert.deepEqual(result.files, []);
    assert.equal(result.clean, false);
  }
});

test("private document import, correction and handoff on isolated Postgres", { skip: process.env.PEARL_TEST_FINANCE_PG !== "1" }, async (t) => {
  await startFinancePostgres(t);
  await withUserDb(user, async (tx) => {
    await tx.insert(schema.financeEntities).values({ userId: user, id: entityId, name: "Personal", slug: "me", taxClass: "individual" });
    await tx.insert(schema.financeTaxYearProfiles).values({
      year, userId: user, residentState: "CO", filingStatus: "single", withholdingFederalYtd: "800", hasW2: true,
    });
  });
  await withUserDb("two", async (tx) => {
    await tx.insert(schema.financeEntities).values({ userId: "two", id: "foreign", name: "Other", slug: "me", taxClass: "individual" });
  });
  const review = () => asUser(() => filingReview(year));
  assert.ok((await review()).checklist.some((x) => x.includes("W-2")));
  const intake = { year, entityId, formKind: "w2" as const, file: new File(["%PDF-test"], "private.pdf") };
  let writes = 0;
  const store = async () => { writes++; return { blobUrl: "private:file" }; };
  await assert.rejects(asUser(() => createTaxDocumentFromUpload({ ...intake, entityId: "foreign" }, store)), /entity/);
  const upload = () => asUser(() => createTaxDocumentFromUpload(intake, store));
  const [first, duplicate] = await Promise.all([upload(), upload()]);
  const { id } = first;
  assert.equal(duplicate.id, id);
  assert.equal(writes, 1);
  const doc = async () => (await review()).documents.find((d) => d.id === id)!;
  const extract = async (detectedYear = year) => ({
    detectedYear, formKind: "w2" as const, payerName: "Employer", needsReview: false,
    lines: [
      { ...line, label: "Wages", sourceBox: "Box 1" },
      { ...line, target: "withholding" as const, label: "Federal", sourceBox: "Box 2",
        taxCharacter: "federal" as const, amount: 800, ssWages: null, medicareWages: null },
    ],
  });
  await runTaxDocumentExtract(user, id, year, 0, false, async () => { throw new Error("private:file"); });
  assert.equal((await doc()).status, "failed");
  await runTaxDocumentExtract(user, id, year, 2, false, () => extract(2024));
  await asUser(() => reviewDocument(id, { year, revision: 4 }, "accept"));
  const post = (revision: number, withholding: unknown[] = []) => asUser(() => commitDocument(id, { year, entityId, revision, withholding }));
  await assert.rejects(post(5), /year/);
  await runTaxDocumentExtract(user, id, year, 5, true, () => extract());
  assert.equal((await doc()).lines.length, 2);
  assert.doesNotMatch(JSON.stringify(await review()), /private:file|blobUrl|rawJson/);
  assert.deepEqual((await withUserDb("two", () => filingReview(year))).documents, []);
  await assert.rejects(withUserDb("two", () => reviewDocument(id, { year, revision: 7 }, "reject")), /not found/);
  await assert.rejects(asUser(() => commitDocument(id, { year: 2026, revision: 7, entityId })), /not found/);
  await assert.rejects(asUser(() => commitDocument(id, { year, revision: 7, entityId: "foreign" })), /entity/);
  await assert.rejects(post(7), /every line/);
  const wages = (await doc()).lines.find((l) => l.target === "activity")!;
  await asUser(() => reviewDocument(id, { year, revision: 7, lineId: wages.id, status: "accepted", amount: 10100 }, "edit"));
  await assert.rejects(asUser(() => reviewDocument(id, { year, revision: 7 }, "reject")), /changed/);
  await asUser(() => reviewDocument(id, { year, revision: 8 }, "accept"));
  await assert.rejects(post(9), /withholding/);
  const { withholding } = await doc();
  assert.deepEqual(withholding, [{ code: "federal", before: 800, after: 800 }]);
  const attempts = await Promise.all([post(9, withholding), post(9, withholding)]);
  assert.equal(attempts[0].committed + attempts[1].committed, 2);
  const income = () => asUser(() => prisma.taxActivity.findMany({ where: { year } }));
  assert.deepEqual((await income()).map((a) => [a.profit, a.entityId, a.ssWages]), [[10100, entityId, 9900]]);
  assert.equal((await asUser(() => prisma.taxYearProfile.findUnique({ where: { year } })))?.withholdingFederalYtd, 800);
  await assert.rejects(runTaxDocumentExtract(user, id, year, 10, true, () => extract()), /Posted/);
  assert.equal((await upload()).duplicate, true);
  const markdown = await asUser(() => accountantWorkpapers(year));
  assert.match(markdown, /Employer/);
  assert.match(markdown, /10100/);
  assert.doesNotMatch(markdown, /private:file|private.pdf|California/);
  await t.test("authenticated private routes use the current user's year and require explicit export", async (t) => {
    const stubs: Record<string, string> = {
      "next/cache": "export const revalidatePath = () => {}",
      "@/lib/finance/session": `
        export const requirePearlSession = req => req.headers.has("test-user")
          ? {user: {id: req.headers.get("test-user")}} : new Response(null, {status: 401});
        export const isPearlSession = value => Boolean(value.user);
      `,
    };
    const hook = registerHooks({ resolve(name, context, next) {
      if (Object.hasOwn(stubs, name)) return { shortCircuit: true, url: `data:text/javascript,${encodeURIComponent(stubs[name])}` };
      return next(name, context);
    } });
    t.after(() => hook.deregister());
    const api = await import("../app/api/v1/tax/documents/route.ts");
    const exporter = await import("../app/api/v1/tax/export/route.ts");
    const commit = await import("../app/api/v1/tax/documents/[id]/commit/route.ts");
    const url = `https://test.invalid/?year=${year}`;
    const request = (body?: object, who = user) => new Request(url, {
      method: body ? "POST" : "GET", headers: { "test-user": who, "content-type": "application/json" },
      body: body ? JSON.stringify(body) : undefined,
    });
    assert.equal((await api.GET(new Request(url))).status, 401);
    const response = await api.GET(request());
    assert.equal(response.headers.get("cache-control"), "private, no-store");
    assert.doesNotMatch(await response.text(), /blobUrl|private:file|rawJson/);
    const context = { params: Promise.resolve({ id }) };
    assert.equal((await commit.POST(request({ year, entityId, revision: 9 }, "two"), context)).status, 400);
    assert.equal((await (await commit.POST(request({ year, entityId, revision: 9 }), context)).json()).committed, 0);
    assert.equal((await exporter.POST(request({ year, format: "pdf" }))).status, 400);
    const attachment = await exporter.POST(request({ year, format: "workpapers" }));
    assert.equal(attachment.headers.get("cache-control"), "private, no-store");
    assert.match(attachment.headers.get("content-disposition")!, /attachment;.*2025\.md/);
    assert.equal(await attachment.text(), markdown);
    assert.doesNotMatch(await (await exporter.POST(request({ year, format: "workpapers" }, "two"))).text(), /Employer/);
  });
  await asUser(() => reopenDocument(id, { year, revision: 10 }));
  assert.equal((await income()).length, 0);
  await asUser(() => reviewDocument(id, { year, revision: 11 }, "reject"));
  assert.equal((await doc()).status, "rejected");

  const manual = { year, entityId, requestId: randomUUID(), payerName: "Broker", formKind: "consolidated_1099" as const };
  const create = () => asUser(() => createTaxDocumentFromUpload(manual, store));
  const broker = (await create()).id;
  assert.equal((await create()).duplicate, true);
  const add = (revision: number, fields: Partial<Fields>) => asUser(() => reviewDocument(broker, {
    year, revision, label: "Broker", target: "activity", status: "accepted", ...fields,
  }, "add"));
  await add(0, { taxCharacter: "ordinary_dividends", amount: 85.52 });
  await add(1, { taxCharacter: "qualified_dividend", amount: 75.21 });
  const sale = { target: "capital_gain", term: "long", proceeds: 500 } as const;
  await assert.rejects(add(2, sale), /basis/);
  await add(2, { ...sale, basis: 250 });
  await asUser(() => commitDocument(broker, { year, revision: 3, entityId }));
  assert.deepEqual((await income()).map((a) => a.profit).sort(), [10.31, 75.21]);
  assert.equal((await asUser(() => prisma.taxCapitalGain.findMany()))[0]?.basis, 250);
  await asUser(() => reopenDocument(broker, { year, revision: 4 }));
  assert.equal((await income()).length, 0);
  assert.equal(await asUser(() => prisma.taxCapitalGain.count()), 0);

  await t.test("stale model output cannot replace a concurrent correction", async () => {
    const retry = await doc();
    await runTaxDocumentExtract(user, id, year, retry.revision, true, async () => {
      const current = await doc();
      await asUser(() => reviewDocument(id, { year, revision: current.revision, lineId: wages.id,
        status: "accepted", amount: 12_345 }, "edit"));
      return extract();
    });
    assert.equal((await doc()).lines.find((l) => l.id === wages.id)?.amount, 12_345);
  });

  await t.test("state withholding totals serialize across documents and preserve later edits", async () => {
    const stateDoc = async () => {
      const result = await asUser(() => createTaxDocumentFromUpload({ ...manual, requestId: randomUUID() }, store));
      await asUser(() => reviewDocument(result.id, { year, revision: 0, label: "CO income tax",
        target: "withholding", taxCharacter: "CO", amount: 2.03, status: "accepted" }, "add"));
      return result.id;
    };
    const first = await stateDoc();
    const second = await stateDoc();
    const body = { year, revision: 1, entityId, withholding: [{ code: "CO", before: 0, after: 2.03 }] };
    await asUser(() => commitDocument(first, body));
    await assert.rejects(asUser(() => commitDocument(second, body)), /withholding/);
    await asUser(() => commitDocument(second, { ...body, withholding: [{ code: "CO", before: 2.03, after: 4.06 }] }));
    await assert.rejects(asUser(() => reopenDocument(first, { year, revision: 2 })), /Withholding changed/);
    const snapshot = await asUser(() => prisma.taxYearProfile.findUnique({ where: { year } }));
    assert.equal(snapshot?.withholdingStateYtd, 4.06);
    assert.equal(snapshot?.withholdingFederalYtd, 800);
    await asUser(() => reopenDocument(second, { year, revision: 2 }));
    await asUser(() => reopenDocument(first, { year, revision: 2 }));
    assert.equal((await asUser(() => prisma.taxYearProfile.findUnique({ where: { year } })))?.withholdingStateYtd, 0);
  });
});
