import { createContext } from "react";

export type PaidActionBlock = "offline" | "signup" | "billing";

export const paidActionMessage = {
  offline: "You’re offline. Keep drafting and send when you’re back online.",
  signup: "Sign up to continue chatting.",
  billing: "Sending is paused. Check your plan or usage limit.",
} satisfies Record<PaidActionBlock, string>;

export function paidActionBlock({
  offline,
  needsSignup,
  billingReady,
}: {
  offline: boolean;
  needsSignup: boolean;
  billingReady: boolean;
}): PaidActionBlock | null {
  if (offline) return "offline";
  if (needsSignup) return "signup";
  return billingReady ? null : "billing";
}

export type PaidActionGate = {
  readonly block: PaidActionBlock | null;
  /** Read again after a picker, permission dialog, or retry backoff. */
  readonly getBlock: () => PaidActionBlock | null;
  readonly refresh: (reason?: "denied") => Promise<void>;
};

/** Inline cards can also render outside a live chat (e.g. a static preview). */
export const ChatActionContext = createContext<PaidActionGate | null>(null);

const billingCode = /^(?:unpaid|payment_failed|payment_required|cloud_sandbox_plan_required|(?:trial_)?cap_reached|guest_limit_reached|billing_(?:misconfigured|required))$/i;
const billingMessage = /(?:http|status)(?: error)?[ :]+402\b|billing (?:required|check failed|is not configured)|(?:coding with cloud sandboxes|cloud sandbox usage) (?:requires|is paused)|subscribe to pearl to keep chatting|last payment failed|usage spend cap|friend-trial usage|(?:free usage|fair-use) allowance|sign up to continue chatting/i;

/** HTTP denials have a status/reason; eve can surface the hook's message alone. */
export function isBillingDenial(error: unknown): boolean {
  if (!error) return false;
  if (typeof error === "string") {
    return billingCode.test(error) || billingMessage.test(error);
  }
  if (typeof error !== "object") return false;
  const { status, statusCode, code, reason, message } = error as Record<string, unknown>;
  return status === 402 || statusCode === 402 ||
    [code, reason, message].some((value) => typeof value === "string" && isBillingDenial(value));
}
