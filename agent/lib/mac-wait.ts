import type { WorkflowToolContext } from "eve/tools";
import { createHook, sleep } from "eve/workflow";
import type { MacToolOutput } from "@/lib/mac-bridge/dispatch";

type WaitScope = {
  id: string;
  sessionId: string;
  turnId: string;
  auth: { principalType?: string; issuer?: string; principalId?: string } | null;
};

async function checkWait(scope: WaitScope): Promise<MacToolOutput> {
  "use step";
  const { requireCoderUserId } = await import("@/lib/coder/principal");
  const { macBridgeEnabled } = await import("@/lib/mac-bridge/contract");
  const { liveMacGrant, markMacWaiting } = await import("@/lib/mac-bridge/store");
  const { settleMacOutput } = await import("@/lib/mac-bridge/dispatch");
  const auth = requireCoderUserId(scope.auth);
  if (!macBridgeEnabled() || "error" in auth) return { status: "error", error: "This Mac access is unavailable." };
  const operation = await markMacWaiting(auth.userId, scope.sessionId, scope.id);
  if (!operation || operation.turnId !== scope.turnId ||
      !await liveMacGrant(auth.userId, operation.grantId, scope.sessionId, scope.turnId)) {
    return { status: "error", error: "No Mac operation with that id is available in this turn." };
  }
  // The screenshot was only stored when the model could see it.
  return settleMacOutput(operation, true);
}

async function abandonWait(scope: WaitScope): Promise<MacToolOutput> {
  "use step";
  const { requireCoderUserId } = await import("@/lib/coder/principal");
  const { cancelMacOperations } = await import("@/lib/mac-bridge/store");
  const auth = requireCoderUserId(scope.auth);
  if ("userId" in auth) await cancelMacOperations(auth.userId, { operationId: scope.id, sessionId: scope.sessionId });
  return { status: "cancelled", error: "Stopped waiting for the Mac operation." };
}

export async function waitForMacOperation({ operationId }: { operationId: string }, ctx: WorkflowToolContext): Promise<MacToolOutput> {
  "use workflow";
  const current = ctx.session.auth.current;
  const scope: WaitScope = {
    id: operationId, sessionId: ctx.session.id, turnId: ctx.session.turn?.id ?? "",
    auth: current ? { principalType: current.principalType, issuer: current.issuer, principalId: current.principalId } : null,
  };
  // Matches macHookToken in lib/mac-bridge/wake.ts.
  const hook = createHook<{ settled: boolean }>({ token: `pearl-mac-bridge:${operationId}` });
  try {
    const conflict = await hook.getConflict();
    const stopped = new Promise<"stopped">(resolve => {
      if (ctx.abortSignal.aborted) resolve("stopped");
      else ctx.abortSignal.addEventListener("abort", () => resolve("stopped"), { once: true });
    });
    const woken = conflict ? null : hook.then(() => "woken" as const);
    for (let attempt = 0; attempt < 30; attempt += 1) {
      const output = await checkWait(scope);
      if (output.status !== "pending") return output;
      const timer = sleep("30s").then(() => "timer" as const);
      const next = await Promise.race(woken ? [woken, timer, stopped] : [timer, stopped]);
      if (next === "stopped") return await abandonWait(scope);
      if (next === "woken") return await checkWait(scope);
    }
    return await abandonWait(scope);
  } finally {
    hook.dispose();
  }
}
