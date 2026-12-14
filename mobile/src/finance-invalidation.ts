import type { QueryClient } from "@tanstack/react-query";

// Historic query keys are siblings ("finances", "finances-accounts", ...),
// not descendants. Refetch observed data and mark inactive screens stale.
export function invalidateFinanceQueries(client: QueryClient, exceptAccounts = false) {
  return client.invalidateQueries({
    predicate: ({ queryKey: [key] }) =>
      typeof key === "string" &&
      (key === "finances" || key.startsWith("finances-")) &&
      !(exceptAccounts && key === "finances-accounts"),
  });
}
