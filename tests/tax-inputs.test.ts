import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test, type TestContext } from "node:test";
import { startFinancePostgres } from "./fixtures/finance-postgres.ts";

function stub(t: TestContext, modules: Record<string, string>) {
  const hooks = registerHooks({
    resolve(specifier, context, next) {
      if (Object.hasOwn(modules, specifier)) {
        return { shortCircuit: true, url: `data:text/javascript,${encodeURIComponent(modules[specifier])}` };
      }
      return next(specifier, context);
    },
  });
  t.after(() => hooks.deregister());
}

test("iOS dollar values reject absent basis and malformed amounts, and round meals in cents", async (t) => {
  stub(t, {
    "./eve-transport": `export const AGENT_URL = "", getAuthCookie = () => null`,
    "./session-store": `export const sessionInvalid = () => {}`,
  });
  const { amount, itemization } = await import("../mobile/src/finance-tax-inputs.ts");
  for (const invalid of ["", "  ", "1,23", "0.005", "Infinity", "1e4", "-10"]) {
    assert.throws(() => amount(invalid, "basis"));
  }
  assert.equal(amount("0", "basis"), 0);
  assert.equal(amount("-1,200.20", "rental", true), -1200.2);
  const categories = ["meals", "other", "travel"].map((id) => ({ id, label: id }));
  assert.deepEqual(itemization({ meals: "10.01", other: "2.02" }, categories), {
    amounts: { meals: 10.01, other: 2.02, travel: 0 }, deductible: 7.03,
  });
});

// PEARL_TEST_FINANCE_PG=1 node --import ./scripts/register-at-alias.mjs --test tests/tax-inputs.test.ts
test("tax input endpoints on an isolated RLS Postgres cluster", {
  skip: process.env.PEARL_TEST_FINANCE_PG !== "1",
}, async (t) => {
  const db = await startFinancePostgres(t);
  stub(t, {
    "next/cache": "export const revalidatePath = () => {}",
    "@/lib/finance/session": `
      export const requirePearlSession = req => ({user: {id: req.headers.get("test-user")}});
      export const isPearlSession = value => Boolean(value.user.id);
    `,
  });
  const setup = await import("../app/api/v1/tax/year-setup/route.ts");
  const profile = await import("../app/api/v1/tax/profile/route.ts");
  const income = await import("../app/api/v1/tax/activity/route.ts");
  const gains = await import("../app/api/v1/tax/capital-gains/route.ts");
  const expenses = await import("../app/api/v1/tax/business-expenses/route.ts");
  const review = await import("../app/api/v1/tax/business-expenses/reviewed/route.ts");
  type Handler = (request: Request) => Promise<Response>;
  async function call(handler: Handler, body?: object, expected = 200, user = "alex", year = 2025) {
    const result = await handler(new Request(`http://test.local/?year=${year}`, {
      method: handler.name, headers: { "test-user": user }, body: body && JSON.stringify(body),
    }));
    const json = await result.json();
    assert.equal(result.status, expected, JSON.stringify(json));
    return json;
  }
  const snapshot = () => call(setup.GET);
  await db.query(`
    insert into finance.entities(id,user_id,name,slug,tax_class) values
      ('me','alex','Me','me','individual'),('llc','alex','Studio','llc','disregarded'),
      ('corp','alex','Co','corp','c_corp'), ('theirs','other','Other','me','individual');
  `);
  const year = 2025;
  await t.test("setup isolates identity, annual answers and withholding", async () => {
    assert.equal((await call(profile.GET)).profile.residentState, "");
    await call(profile.PUT, { legalName: "Alex" }, 400);
    await call(profile.PUT, { filingStatus: "single", residentState: "CO", legalName: "Alex", city: "Denver" });
    await call(profile.PUT, { occupation: "Writer" });
    await call(setup.PUT, { year: "2025x", residentState: "NY" }, 400);
    await call(setup.PUT, { year, filingStatus: "mfj" }, 400);
    await call(setup.PUT, { year, filingStatus: "mfj", residentState: "NY", hasW2: false, priorYearStateTax: 400 });
    await call(setup.PUT, { year, withholdingFederalYtd: 502.73 });
    const { profile: p, agiSupported } = await snapshot();
    assert.equal(p.priorYearStateTax, 400);
    assert.equal(p.hasW2, false);
    assert.equal(p.withholdingFederalYtd, 502.73);
    assert.equal(agiSupported, true);
    assert.equal(p.priorYearAgi, null);
    const agi = { year, priorYearAgi: -3000, priorYearStateAgi: 205000 };
    await call(setup.PUT, agi);
    const saved = (await snapshot()).profile;
    assert.equal(saved.priorYearAgi, agi.priorYearAgi);
    assert.equal(saved.priorYearStateAgi, agi.priorYearStateAgi);
    const identity = (await call(profile.GET)).profile;
    assert.equal(identity.residentState, "CO");
    assert.equal(identity.filingStatus, "single");
    assert.equal(identity.legalName, "Alex");
    assert.equal(identity.city, "Denver");
    assert.equal((await call(setup.GET, undefined, 200, "alex", 2024)).profile.filingStatus, null);
    await call(setup.PUT, { year: 2024, residentState: "NY", filingStatus: "mfj" });
  });

  const wages = { year, taxCharacter: "w2_wages", label: "Acme", entityId: "me", profit: 52000, ssWages: 53000, medicareWages: 53000 };
  await t.test("saved federal and state AGI independently control the prior-year safe harbor", async () => {
    const { withUserDb } = await import("../lib/finance/db/index.ts");
    const { computeTaxesForYear } = await import("../lib/finance/tax-estimator.ts");
    const compute = () => withUserDb("other", () => computeTaxesForYear(2026));
    await call(setup.PUT, {
      year: 2026, filingStatus: "single", residentState: "NY", priorYearFederalTax: 1000,
      priorYearStateTax: 400, priorYearAgi: 150000.01, priorYearStateAgi: 150000,
    }, 200, "other");
    await call(income.POST, {
      ...wages, year: 2026, entityId: "theirs", profit: 100000, ssWages: 100000, medicareWages: 100000,
    }, 200, "other");
    const first = await compute();
    assert.equal(first?.federal.safeHarbor.usd, 1100);
    assert.equal(first?.state?.safeHarbor.usd, 400);
    await call(setup.PUT, { year: 2026, priorYearAgi: 0, priorYearStateAgi: 150000.01 }, 200, "other");
    const edited = await compute();
    assert.equal(edited?.federal.safeHarbor.usd, 1000);
    assert.equal(edited?.state?.safeHarbor.usd, 440);
    await call(setup.PUT, { year: 2026, priorYearAgi: null }, 200, "other");
    assert.equal((await compute())?.federal.safeHarborBasis, "current_year");
    assert.equal((await call(setup.GET, undefined, 200, "other", 2025)).profile.priorYearStateAgi, null);
  });
  await t.test("validates year/entity and prevents duplicate or stale manual corrections", async () => {
    for (const entityId of ["llc", "theirs", "corp"]) await call(income.POST, { ...wages, entityId }, 400);
    await call(income.POST, { ...wages, ssWages: null }, 400);
    await call(income.POST, { ...wages, profit: 4.002 }, 400);
    const { revision } = await snapshot();
    const { activity: { id } } = await call(income.POST, { ...wages, revision });
    await call(income.POST, { ...wages, year: 2024, id }, 400);
    await call(income.POST, { ...wages, label: "  ACME ", confirmSeparateIncome: true }, 409);
    await call(income.POST, { ...wages, id, revision }, 409);
    await call(income.POST, { ...wages, id, profit: 51000 });
    for (const taxCharacter of ["interest", "rental", "k1_ordinary"]) {
      await call(income.POST, { year, taxCharacter, label: taxCharacter, entityId: "me", profit: taxCharacter === "rental" ? -53 : 12 });
    }
    assert.equal((await snapshot()).activities.length, 4);
    assert.equal((await call(setup.GET, undefined, 200, "other")).activities.length, 0);
    await call(expenses.PUT, { year, activityId: id, amounts: { travel: 400 } }, 400);
    await db.query(`
      insert into finance.tax_documents (id,user_id,year,form_kind,file_name,content_type,blob_url)
      values ('posted','alex',2025,'w2','test.pdf','application/pdf','synthetic');
    `);
    await db.query(`insert into finance.tax_document_lines (document_id,user_id,status,target,committed_activity_id)
      values ('posted','alex','committed','activity',$1)`, [id]);
    await call(income.POST, { ...wages, id }, 400);
    await call(income.POST, { ...wages, label: "Other employer" }, 409);
    await call(income.DELETE, { year, id, entityId: "me", revision: (await snapshot()).revision }, 400);
  });
  await t.test("concurrent retries create one entry; posted withholding is a floor, not an addend", async () => {
    const input = { year, entityId: "me", label: "Bank", taxCharacter: "tax_exempt", profit: 1.12 };
    const responses = await Promise.all([1, 2].map(() => income.POST(new Request("http://test.local/", {
      method: "POST", headers: { "test-user": "alex" }, body: JSON.stringify(input),
    }))));
    assert.deepEqual(responses.map((r) => r.status).sort(), [200, 409]);
    const { activities, revision } = await snapshot();
    const [bank] = activities.filter((a) => a.label === "Bank");
    await call(income.DELETE, { year, id: bank.id, entityId: "me", revision });
    assert.equal((await snapshot()).activities.some((a) => a.label === "Bank"), false);
    await db.query(`insert into finance.tax_document_lines (document_id,user_id,status,target,tax_character,amount)
      values ('posted','alex','committed','withholding','federal',500)`);
    await call(setup.PUT, { year, withholdingFederalYtd: 499.99 }, 400);
    await call(setup.PUT, { year, withholdingFederalYtd: 505 });
    assert.equal((await snapshot()).profile.withholdingFederalYtd, 505);
    await call(setup.PUT, { year, priorYearCaTax: 500 }, 400);
    await call(setup.PUT, { year, residentState: "CO" }, 400);
  });
  await t.test("Schedule C recomputes from gross once, and changes reset review", async () => {
    const input = { year, taxCharacter: "schedule_c", label: "Studio", entityId: "llc", grossReceipts: 5000 };
    const { activity: { id } } = await call(income.POST, input);
    const edit = { year, activityId: id, amounts: { meals: 10.01, travel: 800 } };
    await call(expenses.PUT, { ...edit, year: 2024 }, 400);
    await call(expenses.PUT, { ...edit, entityId: "me" }, 400);
    await call(expenses.PUT, { ...edit, amounts: { travel: -1 } }, 400);
    await call(expenses.PUT, edit);
    await call(expenses.PUT, edit);
    const current = async () => (await snapshot()).activities.find((a) => a.id === id);
    assert.equal((await current()).profit, 4194.99);
    await call(review.POST, { year });
    assert.ok((await snapshot()).profile.businessExpensesReviewedAt);
    await call(expenses.PUT, { ...edit, amounts: { travel: 700 } });
    assert.equal((await current()).profit, 4294.99);
    assert.equal((await snapshot()).profile.businessExpensesReviewedAt, null);
    await call(income.POST, { ...input, id, grossReceipts: 6000 });
    assert.equal((await current()).profit, 5294.99);
    await db.query(`alter table finance.tax_activities add constraint test_rollback check (profit <> 5995)`);
    await call(expenses.PUT, { ...edit, amounts: { meals: 10, travel: 0 } }, 500);
    assert.equal((await current()).profit, 5294.99);
    assert.equal((await snapshot()).expenses.find((e) => e.category === "travel").amount, 700);
    await call(expenses.PUT, { ...edit, amounts: { meals: 0, travel: 0 } });
    assert.equal((await current()).profit, 6000);
    assert.equal((await snapshot()).expenses.length, 0);
    const net = await call(income.POST, { ...input, label: "Net only", grossReceipts: null, profit: 1500, confirmSeparateIncome: true });
    await call(expenses.PUT, { ...edit, activityId: net.activity.id }, 400);
    assert.equal((await call(expenses.GET)).activities.length, 2);
  });
  await t.test("sales require basis and term, corrections and filing status are reversible", async () => {
    const sale = { year, description: "Broker", proceeds: 1300, term: "short", date: "2025-02-04" };
    await call(gains.POST, sale, 400);
    await call(gains.POST, { ...sale, basis: 0, term: "unknown" }, 400);
    await call(gains.POST, { ...sale, basis: 0, date: "2024-01-02" }, 400);
    const { id } = await call(gains.POST, { ...sale, basis: 0 });
    await call(gains.POST, { ...sale, basis: 0 }, 409);
    await call(gains.POST, { ...sale, id, basis: 500 });
    assert.equal((await snapshot()).gains[0].basis, 500);
    await call(gains.DELETE, { year, id, revision: (await snapshot()).revision });
    assert.equal((await snapshot()).gains.length, 0);
    await call(setup.PATCH, { year, returnFiledAt: "2025-12-31" }, 400);
    await call(setup.PATCH, { year: 2024, returnFiledAt: "2025-01-31" });
    await call(setup.PUT, { year: 2024, withholdingFederalYtd: 5 }, 400);
    await call(setup.PATCH, { year: 2024, returnFiledAt: null });
    await call(setup.PUT, { year: 2024, withholdingFederalYtd: 5 });
  });
});
