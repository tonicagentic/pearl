import type { DynamicContext, DynamicToolEntry, ToolContext } from "eve/tools";

import { buildNotConnectedToolResult } from "@/lib/chat/connection-prompt";
import { integrationAllowed } from "./gate-integration.ts";
import { latestUserHint, toolSurfaceEnabled } from "./lane-state.ts";
import { isBetterAuthUserPrincipal } from "./user-connection.ts";
import { workProfile } from "./work-mode.ts";

const cues = {
  gmail: /\b(?:gmail|mailbox|inbox|e-?mail|mail|drafts?)\b/i,
  calendar: /\b(?:calendar|meeting|schedule)\b/i,
  drive: /\b(?:drive|google docs?|google sheets?)\b/i,
  github: /\b(?:github|repos?|repositories|pull requests?|prs?)\b/i,
  vercel: /\b(?:vercel|deployments?|deploys?)\b/i,
};

/** The router opens all lanes on tool follow-ups. Avoid grant lookups for unrelated chat. */
export async function connectedToolAllowed(ctx: DynamicContext, provider: keyof typeof cues) {
  if (!toolSurfaceEnabled() && !cues[provider].test(latestUserHint(await ctx.messages()))) {
    return false;
  }
  return integrationAllowed(ctx, provider);
}

export function connectedToolExport<T extends DynamicToolEntry>(
  provider: "gmail" | "calendar" | "drive",
  tool: T,
  options: { write?: boolean } = {},
) {
  const deferred = { ...tool, deferred: true };
  return async (ctx: DynamicContext) => {
    if (!(await connectedToolAllowed(ctx, provider))) return null;
    const profile = ctx.turn ? workProfile.get() : null;
    if (profile?.inline) {
      if (options.write && (profile.plan || profile.mode === "updates")) return null;
      const direct = (profile.mode === "mail" && provider === "gmail") ||
        (profile.mode === "updates" && provider !== "drive");
      return direct ? tool : deferred;
    }
    return toolSurfaceEnabled() ? tool : deferred;
  };
}

export function gmailConnectionFailure(error: string) {
  // A mailbox choice is not an OAuth failure.
  if (/multiple gmail accounts|pass accountId/i.test(error)) {
    return { status: "error", error };
  }
  return buildNotConnectedToolResult("gmail", error);
}

/** Resolve the caller's grant on each call so a Connect card can resume in this session. */
export async function readConnectedAccount<T extends object>(
  ctx: ToolContext,
  provider: "github" | "vercel",
  resolve: (userId: string) => Promise<{ ok: true; token: string } | { ok: false }>,
  read: (token: string) => Promise<T>,
) {
  const principal = ctx.session.auth.current;
  if (!principal?.principalId || !isBetterAuthUserPrincipal(principal)) {
    return buildNotConnectedToolResult(provider, `Sign in with a personal account and connect ${provider} in Settings.`);
  }
  const auth = await resolve(principal.principalId);
  if (!auth.ok) return buildNotConnectedToolResult(provider);
  try {
    return { status: "ok", ...await read(auth.token) };
  } catch (cause) {
    const message = cause instanceof Error ? cause.message : "";
    if (/\b401\b|missing scope|reconnect/i.test(message)) {
      return buildNotConnectedToolResult(provider);
    }
    // Provider errors may contain raw response bodies. Keep them out of the transcript.
    return { status: "error", error: `Could not complete ${ctx.toolName}. Check the resource and account access.` };
  }
}
