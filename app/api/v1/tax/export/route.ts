import { z } from "zod";
import { withUserDb } from "@/lib/finance/db";
import { documentApi, privateHeaders } from "@/lib/finance/tax/document-api";
import { taxYear } from "@/lib/finance/tax/document-review";
import { accountantWorkpapers } from "@/lib/finance/tax/workpaper-export";

export async function POST(request: Request) {
  return documentApi(request, async (userId) => {
    const { year } = z.object({ year: taxYear, format: z.literal("workpapers") }).strict().parse(await request.json());
    const body = await withUserDb(userId, () => accountantWorkpapers(year));
    return new Response(body, { headers: {
      ...privateHeaders,
      "Content-Type": "text/markdown; charset=utf-8",
      "Content-Disposition": `attachment; filename="tax-workpapers-${year}.md"`,
    } });
  });
}
