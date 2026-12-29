import { readFile } from "node:fs/promises";
import { join } from "node:path";

// Under /api/automations because that prefix is already routed to the eve service.
export const MAC_WAKE_PATH = "/api/automations/mac-bridge-wake";
export const macHookToken = (operationId: string) => `pearl-mac-bridge:${operationId}`;

async function eveOrigin(): Promise<string | null> {
  const configured = process.env.EVE_BASE_URL?.trim();
  if (configured) return new URL(configured).origin;
  if (process.env.VERCEL === "1" && process.env.VERCEL_ENV !== "development" && process.env.VERCEL_URL) {
    return `https://${process.env.VERCEL_URL}`;
  }
  if (process.env.NODE_ENV !== "production") {
    try {
      const raw = await readFile(join(process.cwd(), ".eve/next-dev-server.json"), "utf8");
      const origin: unknown = JSON.parse(raw).origin;
      return typeof origin === "string" ? new URL(origin).origin : null;
    } catch {
      return null;
    }
  }
  const origin = process.env.EVE_NEXT_PRODUCTION_ORIGIN?.trim() ||
    `http://127.0.0.1:${process.env.EVE_NEXT_PRODUCTION_PORT?.trim() || "4274"}`;
  return new URL(origin).origin;
}

/** Ask the eve service to resume a waiting mac_wait hook. mac_wait also rechecks on a timer. */
export async function wakeMacWaiter(operation: { id: string; wakeToken: string; waiting: boolean }) {
  if (!operation.waiting) return;
  try {
    const origin = await eveOrigin();
    if (!origin) return;
    const headers = new Headers({ "content-type": "application/json" });
    if (process.env.VERCEL_AUTOMATION_BYPASS_SECRET && process.env.VERCEL_URL &&
        origin === `https://${process.env.VERCEL_URL}`) {
      headers.set("x-vercel-protection-bypass", process.env.VERCEL_AUTOMATION_BYPASS_SECRET);
    }
    await fetch(new URL(MAC_WAKE_PATH, origin), {
      method: "POST", headers, redirect: "error", cache: "no-store",
      body: JSON.stringify({ id: operation.id, token: operation.wakeToken }),
      signal: AbortSignal.timeout(5_000),
    });
  } catch {
    // The waiter's timer recovers a lost wake.
  }
}
