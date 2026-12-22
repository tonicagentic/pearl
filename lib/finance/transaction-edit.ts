/** Only classification fields can change in the register. Keep the saved
 * cursor, order and per-account running balances until the server refresh. */
type ClassifiedRow = {
  id: string;
  type: string;
  category?: {
    id: string;
    slug?: string;
    groupId?: string;
    groupName?: string | null;
    groupKind?: string;
    groupSlug?: string;
  } | null;
  transferPairId?: string | null;
  counterpartyAccount?: { id: string } | null;
};

export function isTransferCategory(slug?: string) {
  return slug === "transfers" || slug === "credit-card-payments";
}

/** Recheck only filters affected by an edit. An existing Spend result is
 * already posted USD, and the memo, date, account and entity cannot change. */
export function stillInRegister(row: ClassifiedRow, params: URLSearchParams) {
  const category = row.category;
  const categoryId = params.get("categoryId");
  const groupId = params.get("groupId");
  const group = params.get("groupName");
  let inboxOnly = ["1", "true"].includes(params.get("inboxOnly") ?? "");
  if (categoryId) {
    if (category?.id !== categoryId) return false;
  } else if (groupId) {
    if (category?.groupId !== groupId) return false;
  } else if (group) {
    if (group.toLowerCase() === "inbox") inboxOnly = true;
    else if (category?.groupName !== group) return false;
  }
  const inbox = !category || category.slug === "uncategorized" || category.groupKind === "inbox";
  if (inboxOnly && !inbox) return false;
  if (!["1", "true"].includes(params.get("spendOnly") ?? "")) return true;
  if (row.transferPairId || row.counterpartyAccount || isTransferCategory(category?.slug)) return false;
  return inboxOnly ? row.type === "expense" :
    !inbox && category.groupKind === "lifestyle" && category.groupSlug !== "taxes" &&
    ["expense", "income", "refund"].includes(row.type);
}

export function patchRegisterRows<T extends ClassifiedRow>(rows: T[], item: T, params: URLSearchParams) {
  const index = rows.findIndex(row => row.id === item.id);
  if (index === -1) return rows;
  const updated = { ...rows[index], ...item };
  const next = rows.slice();
  if (stillInRegister(updated, params)) next[index] = updated;
  else next.splice(index, 1);
  return next;
}
