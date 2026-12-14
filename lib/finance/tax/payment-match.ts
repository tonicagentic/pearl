export type PaidEstimate = {
  id: string;
  date: string;
  amount: number;
  jurisdiction: string;
  transactionId: string | null;
  changed: boolean;
};

export type PaymentCandidate = {
  id: string;
  date: string;
  amount: number;
  account: string;
  memo: string;
};

export type PaymentLedger = { payments: PaidEstimate[]; candidates: PaymentCandidate[] };

// Settlement date can differ from the actual payment date. A suggestion is
// never sufficient to post a credit; the filer must identify the payment.
export function possiblePayments(
  payments: PaidEstimate[],
  candidate: Pick<PaymentCandidate, "amount" | "date">,
  jurisdiction: string,
) {
  return payments.filter(payment =>
    payment.jurisdiction === jurisdiction &&
    Math.round(payment.amount * 100) === Math.round(candidate.amount * 100) &&
    Math.abs(Date.parse(payment.date) - Date.parse(candidate.date)) <= 7 * 86_400_000,
  );
}

export function isPaymentDate(date: string, year: number, today = new Date()) {
  const parsed = new Date(date);
  return /^\d{4}-\d{2}-\d{2}$/.test(date) && Number.isFinite(parsed.getTime()) &&
    parsed.toISOString().slice(0, 10) === date && parsed <= today &&
    date >= `${year}-01-01` && date < `${year + 1}-02-01`;
}
