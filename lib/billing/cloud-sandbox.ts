import {
  getBillingAccess,
  type BillingAccess,
} from "@/lib/billing/accounts";

export const CLOUD_SANDBOX_UPGRADE_MESSAGE =
  "Coding with cloud sandboxes requires Pearl Monthly. Free accounts can still use Pearl’s lightweight shell and file tools.";

export function canUseCloudSandbox(
  access: Pick<BillingAccess, "allowed" | "enabled" | "exempt" | "tier">,
): boolean {
  if (!access.enabled) return true;
  return access.allowed && (access.exempt || access.tier === "paid");
}

export class CloudSandboxPlanError extends Error {
  readonly code = "cloud_sandbox_plan_required";
  readonly status = 402;

  constructor(
    message = CLOUD_SANDBOX_UPGRADE_MESSAGE,
  ) {
    super(message);
    this.name = "CloudSandboxPlanError";
  }
}

/**
 * Fail before opening billable Vercel Sandbox compute. Pearl's in-process
 * just-bash workspace remains available on the free tier.
 */
export async function assertCloudSandboxAccess(
  userId: string,
): Promise<void> {
  const access = await getBillingAccess(userId);
  if (canUseCloudSandbox(access)) return;

  if (access.tier === "free" || access.tier === "guest") {
    throw new CloudSandboxPlanError();
  }

  throw new CloudSandboxPlanError(
    "Cloud sandbox usage is paused. Check your Pearl plan or usage limit.",
  );
}
