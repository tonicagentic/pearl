import { getBillingAccess } from "@/lib/billing/accounts";

/**
 * Check at generation time, not when reading data or serving a cache hit.
 * Optional enrichment must neither bypass a cap nor fail its parent operation
 * if billing is unavailable. Metered turns and tools keep their own spend gates.
 */
export async function canRunOptionalAi(userId: string): Promise<boolean> {
  if (!userId) return false;
  try {
    return (await getBillingAccess(userId)).allowed;
  } catch {
    return false;
  }
}
