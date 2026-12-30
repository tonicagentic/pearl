/**
 * Client-side billing send gate. Matches mobile `billingReady`: guests keep
 * chat chrome, and the eve billing-gate hook remains the hard stop.
 */

export type BillingSendStatus = {
  readonly enabled?: boolean;
  readonly allowed?: boolean;
  readonly exempt?: boolean;
  readonly guest?: boolean;
  readonly message?: string | null;
};

const SECRET = /bearer |token|secret|password|authorization/i;

function safeBillingMessage(message: string | null | undefined): string | null {
  if (typeof message !== "string") return null;
  const text = message.trim();
  if (!text || text.length > 400 || SECRET.test(text)) return null;
  return text;
}

/** Status `message` when `/api/billing/status` reports the account cannot spend. */
export function billingStopMessage(
  status: BillingSendStatus | null | undefined,
): string | null {
  if (!status || status.allowed !== false) return null;
  return safeBillingMessage(status.message);
}

/**
 * True when a signed-in paid or free account should not start a turn.
 * Guests stay on the signup path; billing-off and exempt accounts stay open.
 */
export function billingBlocksSend(
  status: BillingSendStatus | null | undefined,
): boolean {
  if (!status || status.enabled === false || status.exempt || status.guest) {
    return false;
  }
  return status.allowed === false;
}

export async function fetchWebBillingStatus(): Promise<BillingSendStatus | null> {
  try {
    const response = await fetch("/api/billing/status");
    if (response.status === 401 || response.status === 404) return null;
    if (!response.ok) return null;
    return (await response.json()) as BillingSendStatus;
  } catch {
    return null;
  }
}

/** Fresh `/api/billing/status` check before a web send. Fail open to the hook. */
export async function assertWebBillingAllowsSend(): Promise<void> {
  const status = await fetchWebBillingStatus();
  if (!billingBlocksSend(status)) return;
  throw new Error(
    billingStopMessage(status) ??
      "Sending is paused. Check your plan or usage limit.",
  );
}
