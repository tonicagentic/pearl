/** Shared wire contract. USD (not cents); all dates are civil YYYY-MM-DD. */
export type PlanningJurisdiction = "federal" | "CA" | "CO" | "NY" | "NYC";

export type TaxInstallment = {
  jurisdiction: PlanningJurisdiction;
  quarter: number;
  dueDate: string;
  amount: number;
  credited: number;
  remaining: number;
  /** Historical shortfall at this deadline; late payments don't erase it. */
  shortfallAtDeadline: number | null;
  status: "covered" | "overdue" | "due_today" | "upcoming";
};

export type TaxPlanningAmounts = {
  liability: number;
  withholding: number;
  paidEstimates: number;
  otherPayments: number;
  balanceDue: number;
  refund: number;
  /** Annual prepayment target before withholding, not the filing balance. */
  safeHarbor: number;
  safeHarborRemaining: number;
  /** Monthly reserve through year end for the outstanding filing balance. */
  monthlySetAside: number;
};

export type TaxPlanning = {
  year: number;
  planningYear: number;
  filingYear: number;
  asOf: string;
  status: "estimate" | "partial" | "incomplete" | "unsupported";
  /** Null if incomplete or unsupported. A partial total covers modeled rows only. */
  totals: TaxPlanningAmounts | null;
  jurisdictions: Array<TaxPlanningAmounts & {
    jurisdiction: PlanningJurisdiction;
    safeHarborBasis: "current_year" | "prior_year" | "below_threshold";
  }>;
  installments: TaxInstallment[];
  missingInputs: string[];
  assumptions: string[];
  sources: Array<{ jurisdiction: PlanningJurisdiction; label: string; url: string }>;
};

export type TaxPlanningPayload = TaxPlanning;
