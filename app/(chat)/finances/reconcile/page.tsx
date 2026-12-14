import { redirect } from "next/navigation";

export const instant = false;

/** Legacy clear-queue links refer to review, never to a verified statement. */
export default async function FinancesReconcileRedirect({
  searchParams,
}: {
  readonly searchParams: Promise<{ accountId?: string | string[] }>;
}) {
  const { accountId } = await searchParams;
  const id = Array.isArray(accountId) ? accountId[0] : accountId;
  const query = new URLSearchParams({ tab: "review" });
  if (id) query.set("accountId", id);
  redirect(`/finances?${query}`);
}
