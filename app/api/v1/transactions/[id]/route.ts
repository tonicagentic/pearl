import {
  patchTransaction,
  type PatchTransactionInput,
} from "@/lib/finance/api-v1-ledger";
import { formatReportMoney } from "@/lib/finance/report-policy";
import { resolveStatus } from "@/lib/finance/transaction-status";
import { transactionRevision } from "@/lib/finance/transactions";
import { isPearlSession, requirePearlSession } from "@/lib/finance/session";
import { prisma } from "@/lib/finance/prisma";
import { withUserDb } from "@/lib/finance/db";

type RouteContext = { params: Promise<{ id: string }> };

export async function PATCH(request: Request, context: RouteContext) {
  const session = await requirePearlSession(request);
  if (!isPearlSession(session)) return session;
  try {
    return await withUserDb(session.user.id, async () => {
      const { id } = await context.params;
      const body = (await request.json()) as PatchTransactionInput;
      await patchTransaction(id, body);

      const t = await prisma.transaction.findUnique({
        where: { id },
        include: {
          account: { select: { id: true, name: true, type: true, currency: true } },
          counterpartyAccount: { select: { id: true, name: true, type: true } },
          category: {
            select: {
              id: true,
              name: true,
              code: true,
              slug: true,
              group: { select: { name: true, id: true, kind: true, slug: true } },
            },
          },
          contact: { select: { id: true, name: true, kind: true } },
          merchant: { select: { id: true, name: true } },
          bill: { select: { id: true, name: true } },
          trip: { select: { id: true, name: true } },
        },
      });
      if (!t) {
        return Response.json({ error: "Not found" }, { status: 404 });
      }

      const item = {
        id: t.id,
        revision: transactionRevision(t),
        manual: !t.plaidTxnId,
        currency: t.account.currency,
        entityId: t.entityId,
        date: t.date.toISOString(),
        memo: t.memo,
        amount: t.amount,
        amountLabel: formatReportMoney(t.amount, { signed: true, currency: t.account.currency }),
        plaidReviewReason: t.plaidReviewReason,
        type: t.type,
        why: t.why ?? null,
        account: t.account
          ? { id: t.account.id, name: t.account.name, type: t.account.type }
          : null,
        counterpartyAccount: t.counterpartyAccount
          ? {
              id: t.counterpartyAccount.id,
              name: t.counterpartyAccount.name,
              type: t.counterpartyAccount.type,
            }
          : null,
        category: t.category
          ? {
              id: t.category.id,
              name: t.category.name,
              code: t.category.code,
              slug: t.category.slug,
              groupName: t.category.group?.name ?? null,
              groupId: t.category.group?.id,
              groupKind: t.category.group?.kind,
              groupSlug: t.category.group?.slug,
            }
          : null,
        contact: t.contact
          ? { id: t.contact.id, name: t.contact.name, kind: t.contact.kind }
          : null,
        merchant: t.merchant
          ? { id: t.merchant.id, name: t.merchant.name }
          : null,
        billId: t.billId ?? null,
        bill: t.bill ? { id: t.bill.id, name: t.bill.name } : null,
        trip: t.trip ? { id: t.trip.id, name: t.trip.name } : null,
        transferPairId: t.transferPairId ?? null,
        pending: t.pending,
        reconciledAt: t.reconciledAt?.toISOString() ?? null,
        status: resolveStatus({
          pending: t.pending,
          reconciledAt: t.reconciledAt,
          categoryId: t.categoryId,
          categorySlug: t.category?.slug ?? null,
          uncategorizedId: null,
        }),
      };

      return Response.json({ item });
    });
  } catch (err) {
    return Response.json(
      { error: err instanceof Error ? err.message : "Update failed" },
      { status: 400 },
    );
  }
}