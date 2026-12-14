import { z } from "zod";
import { prisma } from "@/lib/finance/prisma";
import { check } from "@/lib/finance/tax/document-review";
import { taxDate } from "@/lib/finance/tax/year";
import { Conflict, forEdit, id, positive, revision, taxRequest } from "../year-setup/inputs";

// Capital lots belong to the personal return, not an entity or account.
const lot = revision.extend({
  id: id.optional(), description: id, proceeds: positive, basis: positive,
  term: z.enum(["short", "long"]), date: z.iso.date().nullish(),
  notes: z.string().max(2000).nullish(), confirmSeparateIncome: z.boolean().optional(),
}).strict();

export function POST(request: Request) {
  return taxRequest(request, async () => {
    const input = lot.parse(await request.json());
    const { year, description, term, date, proceeds, basis } = input;
    check(!date || date.startsWith(`${year}-`), `The sale date must be in ${year}.`);
    const { gains, sales, activities } = await forEdit(input);
    const existing = gains.find((g) => g.id === input.id);
    check(!input.id || (existing && !existing.posted), "Choose a manual sale for this year. Correct documents at their source.");
    const others = gains.filter((g) => g.id !== input.id);
    if (others.some((g) => g.description.trim().toLowerCase() === description.toLowerCase() &&
      g.term === term && g.date === (date ?? null) && g.proceeds === proceeds && g.basis === basis) ||
      sales.some((s) => s.proceeds === proceeds && s.basis === basis && s.term === term &&
        (!date || s.date.toISOString().slice(0, 10) === date))) {
      throw new Conflict("This sale is already recorded. Correct the original entry.");
    }
    if (!input.confirmSeparateIncome && (others.length || sales.length ||
      activities.some((a) => ["ltcg", "stcg"].includes(a.taxCharacter)))) {
      throw new Conflict("Confirm that this sale is not included in another entry or summary.");
    }
    const data = {
      year, description, proceeds, basis, term, date: date ? taxDate(date) : null,
      ...(input.notes !== undefined ? { notes: input.notes } : {}),
    };
    const gain = existing ? await prisma.taxCapitalGain.update({ where: { id: existing.id, year }, data })
      : await prisma.taxCapitalGain.create({ data });
    return { ok: true, id: gain.id };
  });
}

export function DELETE(request: Request) {
  return taxRequest(request, async () => {
    const input = revision.extend({ id }).required().parse(await request.json());
    const { gains } = await forEdit(input);
    check(gains.some((g) => g.id === input.id && !g.posted), "Choose a manual sale for this year.");
    await prisma.taxCapitalGain.delete({ where: { id: input.id, year: input.year } });
    return { ok: true };
  });
}
