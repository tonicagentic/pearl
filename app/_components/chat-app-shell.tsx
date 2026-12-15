import { Suspense, type ReactNode } from "react";
import { AgentChatBootstrapSync } from "@/app/_components/agent-chat-bootstrap-sync";
import { AgentChatShell } from "@/app/_components/agent-chat-shell";
import { FirstRunGate } from "@/components/onboarding/first-run-gate";
import { listCustomAgents } from "@/lib/custom-agents/store";
import { listChatsPageByUser } from "@/lib/db/queries";
import { getServerViewer } from "@/lib/session";
import { live } from "@/lib/finance/dynamic";
import { getInitialSetupStatus, getSetupStatus } from "@/lib/setup";

/**
 * Shared chat chrome: sidebar shell with a deferred bootstrap that fills in
 * the real viewer, setup status, and chat history once they resolve.
 */
export function ChatAppShell({ children }: { readonly children: ReactNode }) {
  const setupStatus = getInitialSetupStatus();

  return (
    <AgentChatShell
      initialChats={[]}
      initialNextCursor={null}
      initialAgents={[]}
      setupStatus={setupStatus}
      viewer={null}
    >
      {children}
      <FirstRunGate />
      <div className="hidden" aria-hidden>
        <Suspense fallback={null}>
          <ResolvedChatBootstrap />
        </Suspense>
      </div>
    </AgentChatShell>
  );
}

async function ResolvedChatBootstrap() {
  await live();
  const setupStatus = await getSetupStatus();
  const viewer = await getServerViewer(setupStatus);
  const appReady = setupStatus.appReady;
  const canLoad =
    Boolean(viewer) && appReady && setupStatus.storageMode === "database";
  const [initialChatsPage, agents] = canLoad
    ? await Promise.all([
        listChatsPageByUser(viewer!.id),
        listCustomAgents(viewer!.id),
      ])
    : [{ items: [], nextCursor: null }, []];

  return (
    <AgentChatBootstrapSync
      agents={agents.map((row) => ({
        id: row.id,
        name: row.name,
        chatId: row.chatId,
        projectName: row.projectName,
      }))}
      chats={initialChatsPage.items}
      nextCursor={initialChatsPage.nextCursor}
      setupStatus={setupStatus}
      viewer={viewer}
    />
  );
}
