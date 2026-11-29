import { redirect } from "next/navigation";

/** Tab routes folded into the Finances hub. */
export default function FinancesTransactionsRedirect() {
  redirect("/finances");
}
