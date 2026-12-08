import { prisma } from "@/lib/finance/prisma";

/**
 * Coerce ledger `type` from chart placement so Income-group rows are not
 * left as expense (and lifestyle stays expense).
 */
export function txnTypeForCategoryMeta(opts: {
  readonly categorySlug: string | null | undefined;
  readonly groupSlug: string | null | undefined;
  readonly groupKind: string | null | undefined;
}): "income" | "expense" | "transfer" | "tax_payment" | null {
  const slug = opts.categorySlug ?? "";
  const groupSlug = opts.groupSlug ?? "";
  if (slug === "transfers" || slug === "credit-card-payments") {
    return "transfer";
  }
  if (groupSlug === "taxes" || slug.includes("tax")) {
    return "tax_payment";
  }
  if (groupSlug === "income") return "income";
  if (opts.groupKind === "lifestyle" || opts.groupKind === "inbox") {
    return "expense";
  }
  return null;
}

export async function txnTypeForCategoryId(
  categoryId: string | null | undefined,
): Promise<"income" | "expense" | "transfer" | "tax_payment" | null> {
  if (!categoryId) return null;
  const cat = await prisma.category.findUnique({
    where: { id: categoryId },
    select: {
      slug: true,
      group: { select: { slug: true, kind: true } },
    },
  });
  if (!cat) return null;
  return txnTypeForCategoryMeta({
    categorySlug: cat.slug,
    groupSlug: cat.group.slug,
    groupKind: cat.group.kind,
  });
}
