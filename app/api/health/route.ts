import { connection } from "next/server";

import { isDatabaseConfigured, isDatabaseSchemaReady } from "@/lib/db/client";

export async function GET() {
  await connection();
  const databaseConfigured = isDatabaseConfigured();
  const schemaReady = databaseConfigured ? await isDatabaseSchemaReady() : false;
  const production = process.env.NODE_ENV === "production" || Boolean(process.env.VERCEL);
  const ok = production ? databaseConfigured && schemaReady : !databaseConfigured || schemaReady;
  return Response.json(
    {
      ok,
      database: databaseConfigured ? (schemaReady ? "ready" : "unavailable") : "unconfigured",
    },
    {
      status: ok ? 200 : 503,
      headers: { "Cache-Control": "no-store" },
    },
  );
}
