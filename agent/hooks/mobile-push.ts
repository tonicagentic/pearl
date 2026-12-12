import { defineHook } from "eve/hooks";
import { eq } from "drizzle-orm";

import { getAutomationByChatId } from "@/lib/automations";
import { getEffectiveAppUrl } from "@/lib/auth-url";
import { filterAlertPushTokens } from "@/lib/attention/filter-alert-tokens";
import { listClientAttentionForUser } from "@/lib/db/attention";
import {
  countWaitingChatsForUser,
  getChatLinkByEveSessionId,
  markChatRead,
} from "@/lib/db/queries";
import {
  claimPushDelivery,
  hasPushDelivery,
  listDevicePushTokensForUser,
  type PushDeliveryKind,
} from "@/lib/db/push";
import { db } from "@/lib/db/client";
import { user } from "@/lib/db/schema";
import { sendAutomationFinishedEmail } from "@/lib/email/resend";
import { sendExpoPush } from "@/lib/push/expo";

function truncate(text: string, max: number): string {
  const trimmed = text.trim().replace(/\s+/g, " ");
  if (trimmed.length <= max) {
    return trimmed;
  }
  return `${trimmed.slice(0, Math.max(0, max - 1)).trimEnd()}…`;
}

function turnIdFromInteractionSubject(subject: {
  readonly turnId?: string;
  readonly callId?: string;
  readonly taskId?: string;
  readonly responseId?: string;
}): string | null {
  return typeof subject.turnId === "string" && subject.turnId
    ? subject.turnId
    : null;
}

async function deliverPush(input: {
  readonly sessionId: string;
  readonly turnId: string;
  readonly kind: PushDeliveryKind;
  readonly userId: string;
  readonly chatId: string;
  readonly title: string;
  readonly body: string;
}): Promise<void> {
  if (input.kind === "replied") {
    // A park already notified this turn; the later settle is silent.
    if (
      await hasPushDelivery({
        sessionId: input.sessionId,
        turnId: input.turnId,
        kind: "needs_you",
      })
    ) {
      return;
    }
  }

  const claimed = await claimPushDelivery({
    sessionId: input.sessionId,
    turnId: input.turnId,
    kind: input.kind,
  });
  if (!claimed) {
    return;
  }

  const tokens = await listDevicePushTokensForUser(input.userId);
  if (tokens.length === 0) {
    return;
  }

  const attention = await listClientAttentionForUser(input.userId);
  const filtered = filterAlertPushTokens({
    tokens,
    attention,
    chatId: input.chatId,
    sessionId: input.sessionId,
  });
  if (filtered.tokens.length === 0) {
    // Claim stays: a hook retry must not banner after the viewer leaves.
    return;
  }

  const waitingBadge = await countWaitingChatsForUser(input.userId);

  await sendExpoPush(
    filtered.tokens.map((row) => ({
      to: row.token,
      title: input.title,
      body: input.body,
      sound: "default" as const,
      badge: waitingBadge,
      data: {
        chatId: input.chatId,
        badge: String(waitingBadge),
      },
    })),
  );
}

async function resolveOwnedChat(sessionId: string, principalId: string | null) {
  if (!principalId) {
    return null;
  }

  const chat = await getChatLinkByEveSessionId(sessionId);
  if (!chat || chat.userId !== principalId) {
    return null;
  }

  return chat;
}

/**
 * True when a turn completed intentionally without a reply (e.g. via `no_reply`
 * on a quiet monitor check). Quiet settlements must not send push, email, or
 * Feed action cards.
 */
export function isSilentTurnSettlement(input: {
  readonly outcome: string;
  readonly reply?: readonly string[];
}): boolean {
  return input.outcome === "completed" && (input.reply?.length ?? 0) === 0;
}

async function notifyAutomationSettled(input: {
  readonly chatId: string;
  readonly userId: string;
  readonly sessionId: string;
  readonly turnId: string;
  readonly failed: boolean;
  readonly silent: boolean;
}): Promise<boolean> {
  const automation = await getAutomationByChatId(input.chatId);
  if (!automation) {
    return false;
  }

  if (input.silent && !input.failed) {
    try {
      await markChatRead({ chatId: input.chatId, userId: input.userId });
    } catch {
      // Best-effort unread cleanup.
    }
    return true;
  }

  const title = automation.name || "Automation";
  const body = input.failed
    ? "Pearl couldn't finish."
    : "Pearl finished.";

  // Surface the run in Feed only when it actually replied or failed.
  try {
    const { upsertActionCard } = await import("@/lib/feed/action-cards");
    await upsertActionCard(input.userId, {
      source: "automation",
      title,
      summary: input.failed
        ? "Automation run failed — open to review."
        : "Automation ran — open to review the result.",
      ctaLabel: "Review run",
      prompt: `Open the automation run "${title}" (chat ${input.chatId}) and summarize what happened. Continue any follow-ups that still need me.`,
      payloadJson: {
        chatId: input.chatId,
        eveScheduleName: automation.eveScheduleName || null,
        automationName: title,
      },
      chatId: input.chatId,
      dedupeKey: `automation-run:${input.chatId}`,
      expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
    });
  } catch {
    // Feed card is best-effort; never fail settlement notifications.
  }

  if (automation.notifyPush) {
    await deliverPush({
      sessionId: input.sessionId,
      turnId: input.turnId,
      kind: input.failed ? "failed" : "replied",
      userId: input.userId,
      chatId: input.chatId,
      title,
      body,
    });
  }

  if (automation.notifyEmail) {
    try {
      const [owner] = await db
        .select({ email: user.email })
        .from(user)
        .where(eq(user.id, input.userId))
        .limit(1);
      const to = owner?.email?.trim();
      if (to && !to.endsWith(".pearl.local") && to !== "local@eve.dev") {
        const base = getEffectiveAppUrl().replace(/\/$/, "");
        await sendAutomationFinishedEmail({
          to,
          automationName: title,
          chatUrl: `${base}/chat/${input.chatId}`,
          failed: input.failed,
        });
      }
    } catch {
      // Email is best-effort; never fail the turn.
    }
  }

  return true;
}

/**
 * Push a banner when a chat turn reaches a boundary the phone user should
 * see while the app is closed or on another session. Never throws: a hook
 * failure would fail the turn.
 */
export default defineHook({
  events: {
    async "interaction.opened"(event, ctx) {
      try {
        const kind = event.data.request.kind;
        if (kind === "sign-in") {
          // OAuth challenges keep their own stream; skip device push.
          return;
        }

        const turnId =
          event.scope?.turnId ??
          turnIdFromInteractionSubject(event.data.subject);
        if (!turnId) {
          return;
        }

        const principalId =
          ctx.session.auth.current?.principalId ??
          ctx.session.auth.initiator?.principalId ??
          null;
        const chat = await resolveOwnedChat(ctx.session.id, principalId);
        if (!chat) {
          return;
        }

        // Automation HITL still notifies — the user must respond.
        const prompt = event.data.request.prompt?.trim();
        await deliverPush({
          sessionId: ctx.session.id,
          turnId,
          kind: "needs_you",
          userId: chat.userId,
          chatId: chat.id,
          title: "Pearl needs you",
          body: truncate(
            prompt || event.data.request.title || chat.title || "Respond to continue.",
            140,
          ),
        });
      } catch {
        // Observe-only: never fail the turn for a push delivery error.
      }
    },

    async "turn.settled"(event, ctx) {
      try {
        const outcome = event.data.outcome;
        if (outcome === "cancelled") {
          return;
        }

        const turnId = event.data.turnId;
        const principalId =
          ctx.session.auth.current?.principalId ??
          ctx.session.auth.initiator?.principalId ??
          null;
        const chat = await resolveOwnedChat(ctx.session.id, principalId);
        if (!chat) {
          return;
        }

        const failed = outcome === "failed";
        const silent = isSilentTurnSettlement({
          outcome,
          reply: event.data.reply,
        });
        const handled = await notifyAutomationSettled({
          chatId: chat.id,
          userId: chat.userId,
          sessionId: ctx.session.id,
          turnId,
          failed,
          silent,
        });
        if (handled) {
          return;
        }

        if (silent && !failed) {
          try {
            await markChatRead({ chatId: chat.id, userId: chat.userId });
          } catch {
            // Best-effort unread cleanup.
          }
          return;
        }

        if (failed) {
          await deliverPush({
            sessionId: ctx.session.id,
            turnId,
            kind: "failed",
            userId: chat.userId,
            chatId: chat.id,
            title: chat.title || "Pearl",
            body: "Pearl couldn't finish.",
          });
          return;
        }

        await deliverPush({
          sessionId: ctx.session.id,
          turnId,
          kind: "replied",
          userId: chat.userId,
          chatId: chat.id,
          title: chat.title || "Pearl",
          body: "Pearl replied.",
        });
      } catch {
        // Observe-only: never fail the turn for a push delivery error.
      }
    },
  },
});
