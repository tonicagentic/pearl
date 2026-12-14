import { isPearlSession, requirePearlSession } from "@/lib/finance/session";
import { prisma } from "@/lib/finance/prisma";
import { revalidatePath } from "next/cache";
import { withUserDb } from "@/lib/finance/db";
import { lockPaymentYear, paymentInput, paymentLedger, PaymentError, paymentYear, recordEstimate } from "@/lib/finance/tax/payment-ledger";

export async function GET(request: Request) {
  const session = await requirePearlSession(request);
  if (!isPearlSession(session)) return session;
  const year = paymentYear.safeParse(Number(new URL(request.url).searchParams.get("year")));
  if (!year.success) return Response.json({ error: "Select a tax year." }, { status: 400 });
  return withUserDb(session.user.id, async () => Response.json(await paymentLedger(year.data)));
}

export async function DELETE(request: Request) {
  const session = await requirePearlSession(request);
  if (!isPearlSession(session)) return session;
  const { id, year, confirmed } = await request.json().catch(() => null) ?? {};
  if (typeof id !== "string" || !id || !paymentYear.safeParse(year).success || confirmed !== true) {
    return Response.json({ error: "Confirm the payment and year." }, { status: 400 });
  }
  try {
    const result = await withUserDb(session.user.id, async () => {
      await lockPaymentYear(year);
      return prisma.taxEvent.deleteMany({ where: { id, year, type: "estimated_payment" } });
    });
    revalidatePath("/finances");
    return Response.json({ removed: result.count });
  } catch (error) {
    if (error instanceof PaymentError) return Response.json({ error: error.message }, { status: 409 });
    throw error;
  }
}

export async function POST(request: Request) {
  const session = await requirePearlSession(request);
  if (!isPearlSession(session)) return session;
  try {
    return await withUserDb(session.user.id, async () => {
      const body = (await request.json()) as {
        year?: number;
        date?: string;
        type?: string;
        jurisdiction?: string | null;
        quarter?: number | null;
        amount?: number;
        notes?: string | null;
      };

      const year = Number(body.year);
      if (body.type === "estimated_payment") {
        const input = paymentInput.safeParse(body);
        if (!input.success) return Response.json({
          error: "Confirm the year, jurisdiction, amount and actual payment date.",
        }, { status: 400 });
        const id = await recordEstimate(input.data);
        revalidatePath("/finances");
        return Response.json({ ok: true, id });
      }
      const day = new Date(body.date ?? "");
      if (!paymentYear.safeParse(year).success || !body.date || !body.type ||
          !Number.isFinite(day.getTime()) || day.toISOString().slice(0, 10) !== body.date ||
          day.getUTCFullYear() !== year || !body.amount || !Number.isFinite(body.amount) || body.amount < 0 ||
          !["retirement_contribution", "health_insurance_deduction"].includes(body.type)) {
        return Response.json(
          { error: "Confirm the year, date, type and positive amount. Enter sales with basis in Inputs." },
          { status: 400 },
        );
      }

      await lockPaymentYear(year);
      const event = await prisma.taxEvent.create({
        data: {
          year,
          date: day,
          type: body.type,
          jurisdiction: body.jurisdiction || null,
          quarter: body.quarter ?? null,
          amount: body.amount,
          notes: body.notes ?? null,
        },
      });

      revalidatePath("/taxes");
      revalidatePath("/");
      return Response.json({ ok: true, id: event.id });
    });
  } catch (err) {
    return Response.json(
      { error: err instanceof PaymentError ? err.message : "Could not save this tax record." },
      { status: err instanceof PaymentError ? 409 : 400 },
    );
  }
}
