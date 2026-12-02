/**
 * Idempotency key for an App Store consumable refund notification.
 * The original transaction row stays so a replayed REFUND cannot subtract
 * the same credits twice.
 */
export function appleConsumableRefundId(transactionId: string): string {
  return `refund:${transactionId}`;
}
