import { AGENT_URL, getAuthCookie } from "./eve-transport";
import { sessionInvalid } from "./session-store";

export const situations = {
  hasW2: "W-2 wages", hasSelfEmployment: "Self-employment", hasInvestments: "Investments",
  hasRental: "Rental", hasK1: "K-1",
};
export const totals = {
  priorYearFederalTax: "Federal tax", priorYearStateTax: "State tax", priorYearLocalTax: "Local tax",
  withholdingFederalYtd: "Federal withholding", withholdingStateYtd: "State withholding",
  withholdingLocalYtd: "Local withholding",
};
export const incomeKinds = {
  w2_wages: "W-2 wages", schedule_c: "Self-employment (Schedule C)", interest: "Interest",
  ordinary_dividends: "Nonqualified dividends", qualified_dividend: "Qualified dividends",
  tax_exempt: "Tax-exempt interest", rental: "Rental income", k1_ordinary: "K-1 income",
};

export type YearSetup = Record<keyof typeof situations, boolean | null> & Record<keyof typeof totals, number> & {
  filingStatus: string | null;
  residentState: string | null;
  residentLocality: string | null;
  partYearResident: boolean;
  hasDependents: boolean;
  deductionMethod: string;
  priorYearAgi: number | null;
  priorYearStateAgi: number | null;
  returnFiledAt: string | null;
  businessExpensesReviewedAt: string | null;
};

export type Income = {
  id: string; entityId: string; label: string; formType: string; taxCharacter: string;
  profit: number; grossReceipts: number | null; expenses: number | null;
  ssWages: number | null; medicareWages: number | null; qbiAmount: number | null; posted: boolean;
};
export type Sale = {
  id: string; description: string; term: string; date: string | null;
  proceeds: number; basis: number; posted: boolean;
};
export type TaxInputs = {
  year: number;
  revision: string;
  profile: YearSetup;
  agiSupported: boolean;
  entities: { id: string; name: string; taxClass: string }[];
  activities: Income[];
  gains: Sale[];
  sales: { id: string; date: string; term: string | null; amount: number }[];
  expenses: { activityId: string; category: string; amount: number }[];
  categories: { id: string; label: string }[];
  withholding: Record<string, number>;
};

export function incomeType(item: Income) {
  const legacy: Record<string, string> = { w2: "w2_wages", schedule_e: "rental", k1: "k1_ordinary" };
  return item.taxCharacter || legacy[item.formType] || item.formType;
}

export function amount(text: string, label: string, signed = false) {
  const value = text.trim();
  if (!/^-?(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{1,2})?$/.test(value)) {
    throw new Error(`Enter ${label} in dollars and cents.`);
  }
  const result = Number(value.replaceAll(",", ""));
  if (Math.abs(result) >= 1e12 || (!signed && result < 0)) throw new Error(`Check ${label}.`);
  return result;
}

export function itemization(fields: Record<string, string>, categories: TaxInputs["categories"]) {
  const amounts: Record<string, number> = {};
  let cents = 0;
  for (const { id, label } of categories) {
    const value = fields[id]?.trim();
    amounts[id] = value ? amount(value, label) : 0;
    const full = Math.round(amounts[id] * 100);
    cents += id === "meals" ? Math.round(full / 2) : full;
  }
  return { amounts, deductible: cents / 100 };
}

async function request(path: string, method: string, data?: object) {
  const credential = getAuthCookie();
  if (!credential) throw new Error("Sign in to review tax inputs.");
  const response = await fetch(`${AGENT_URL}/api/v1/tax/${path}`, {
    method,
    headers: { "content-type": "application/json", authorization: `Bearer ${credential}` },
    body: data ? JSON.stringify(data) : undefined,
  });
  if (response.status === 401) {
    sessionInvalid();
    throw new Error("Sign in to review tax inputs.");
  }
  const result = await response.json().catch(() => null);
  if (!response.ok || !result) throw new Error(result?.error ?? "Refresh tax inputs and try again.");
  return result;
}

export async function fetchTaxInputs(year: number): Promise<TaxInputs> {
  const result = await request(`year-setup?year=${year}`, "GET");
  if (result.year !== year || !result.revision) throw new Error("Check the tax year and refresh.");
  return result;
}

export type InputChange = {
  path: "year-setup" | "activity" | "business-expenses" | "business-expenses/reviewed" | "capital-gains";
  method: "PUT" | "PATCH" | "POST" | "DELETE";
  values: object;
};

export async function saveTaxInputs({ year, revision }: TaxInputs, change: InputChange) {
  // Amount parsing is also used outside React Native.
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { financeReady, saveFinance } = require("./offline/finance") as typeof import("./offline/finance");
  if (financeReady() && change.method !== "PATCH") {
    const { path, method, values } = change;
    const intent = path === "year-setup" ? "setup" : path === "activity" ? method === "DELETE" ? "removeIncome" : "income"
      : path === "capital-gains" ? method === "DELETE" ? "removeGain" : "gain"
        : path === "business-expenses" ? "expenses" : "review";
    const id = "id" in values && typeof values.id === "string" ? values.id : undefined;
    const creates = !id && (intent === "income" || intent === "gain");
    saveFinance("tax.edit", { year, intent, values }, creates ? undefined : id ?? String(year), undefined, revision);
    return;
  }
  await request(change.path, change.method, { ...change.values, year, revision });
}
