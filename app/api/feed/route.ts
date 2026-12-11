import { NextResponse } from "next/server";

import {
  listActiveActionCards,
  refreshProactiveActionCards,
} from "@/lib/feed/action-cards";
import { listActiveFeedPanels } from "@/lib/feed/panels";
import { RateLimitError, enforceRateLimit } from "@/lib/rate-limit";
import { getServerViewer } from "@/lib/session";
import { getSetupStatus } from "@/lib/setup";

const PRIVATE = { "Cache-Control": "private, no-store" };

function serializeCard(card: Awaited<ReturnType<typeof listActiveActionCards>>[number]) {
  return {
    id: card.id,
    source: card.source,
    title: card.title,
    summary: card.summary,
    ctaLabel: card.ctaLabel,
    prompt: card.prompt,
    payloadJson: card.payloadJson,
    status: card.status,
    scheduledFor: card.scheduledFor?.toISOString() ?? null,
    expiresAt: card.expiresAt?.toISOString() ?? null,
    chatId: card.chatId,
    dedupeKey: card.dedupeKey,
    createdAt: card.createdAt.toISOString(),
    updatedAt: card.updatedAt.toISOString(),
  };
}

function serializePanel(panel: Awaited<ReturnType<typeof listActiveFeedPanels>>[number]) {
  return {
    id: panel.id,
    title: panel.title,
    subtitle: panel.subtitle,
    specJson: panel.specJson,
    dataSource: panel.dataSource,
    stateJson: panel.stateJson,
    position: panel.position,
    chatId: panel.chatId,
    pinned: panel.pinned,
    createdAt: panel.createdAt.toISOString(),
    updatedAt: panel.updatedAt.toISOString(),
  };
}

export async function GET(request: Request) {
  const setupStatus = await getSetupStatus();
  if (!setupStatus.appReady || setupStatus.storageMode !== "database") {
    return NextResponse.json(
      { cards: [], panels: [] },
      { headers: PRIVATE },
    );
  }

  const viewer = await getServerViewer(setupStatus, request.headers);
  if (!viewer) {
    return NextResponse.json(
      { error: "Sign in to view your Feed." },
      { status: 401, headers: PRIVATE },
    );
  }

  try {
    await enforceRateLimit({
      prefix: "feed",
      key: viewer.id,
      limit: 60,
      windowSeconds: 60,
    });
  } catch (error) {
    if (error instanceof RateLimitError) {
      return NextResponse.json(
        { error: error.message },
        {
          status: 429,
          headers: { ...PRIVATE, "Retry-After": String(error.retryAfter) },
        },
      );
    }
    throw error;
  }

  await refreshProactiveActionCards(viewer.id).catch(() => {});

  const [cards, panels] = await Promise.all([
    listActiveActionCards(viewer.id),
    listActiveFeedPanels(viewer.id),
  ]);

  return NextResponse.json(
    {
      cards: cards.map(serializeCard),
      panels: panels.map(serializePanel),
    },
    { headers: PRIVATE },
  );
}
