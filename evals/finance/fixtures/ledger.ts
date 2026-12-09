import { gateAssertion } from "../../assertions.ts";

/** Detect Pearl Finances ledger tool usage (spend / accounts / transactions). */

const FINANCE_TOOL_NAMES = [
  "get_spend_summary",
  "list_finance_accounts",
  "search_finance_transactions",
] as const;

export function usedFinanceLedgerTools(
  toolCalls: ReadonlyArray<{ readonly name: string }>,
): boolean {
  return toolCalls.some((call) => {
    const name = call.name.toLowerCase();
    return FINANCE_TOOL_NAMES.some(
      (hint) => name === hint || name.endsWith(`__${hint}`),
    );
  });
}

export function usedXeroTools(
  toolCalls: ReadonlyArray<{ readonly name: string }>,
): boolean {
  return toolCalls.some((call) => call.name.toLowerCase().includes("xero"));
}

export const noXeroGate = gateAssertion(
  "no-xero",
  (value) => (value === true ? 1 : 0),
);
