import { redirect } from "next/navigation";

/** Bank feeds moved to Settings → Money. */
export default function FinancesConnectionsRedirect() {
  redirect("/settings/money/bank-feeds");
}
