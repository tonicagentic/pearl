import { useCallback, useMemo, useRef, type RefObject } from "react";
import { View } from "react-native";
import { router } from "expo-router";
import {
  BottomSheetModal,
  BottomSheetView,
  type BottomSheetModal as BottomSheetModalRef,
} from "@expo/ui/community/bottom-sheet";
import { AssistantRuntimeProvider } from "@assistant-ui/react-native";

import { EveAuthorization } from "@/components/assistant-ui/elements/authorization";
import { SubagentRunsProvider } from "@/components/assistant-ui/elements/task-card.aui";
import { Thread } from "@/components/assistant-ui/elements/thread.aui";
import { SubagentTranscriptSheet } from "@/components/assistant-ui/elements/subagent-transcript-sheet";
import { AgentSettingsModal } from "@/components/custom-agents/agent-settings-modal";
import { SpecialistSettingsSheet } from "@/components/home/specialist-settings-sheet";
import { ChatEmptyOverview } from "@/components/home/track-screen";
import {
  ComputerPanel,
  type ComputerEditableOpen,
} from "@/components/chat/computer-panel";
import { FileCanvas } from "@/components/chat/file-canvas";
import { ProjectPickerModal } from "@/components/chat/project-picker-modal";
import { ThreadCostDrawer } from "@/components/chat/thread-cost-drawer";
import { SignupSheet } from "@/components/auth/signup-sheet";
import { BillingGateScreen } from "@/components/settings/billing-gate-screen";
import { OfflineBanner } from "@/components/shell/offline-banner";
import { EveEventsProvider } from "@/src/chat/eve-events";
import {
  ConversationProvider,
  agentForCall,
  useChatConversation,
  type ChatConversation,
} from "@/src/conversation-context";
import type { PendingWaitKind } from "@/src/message-projection";
import {
  SubagentInspectProvider,
  useSubagentInspect,
} from "@/src/subagent-inspect-context";
import type { CustomAgentRef } from "@/src/chats-client";

const COMPUTER_SHEET_SNAP_POINTS = ["92%"] as const;

export type ChatScreenBodyProps = {
  readonly billingReady: boolean;
  readonly markBillingReady: () => void;
  readonly events: readonly unknown[];
  readonly conversation: ChatConversation;
  readonly waitKind: PendingWaitKind | null;
  readonly runtime: React.ComponentProps<
    typeof AssistantRuntimeProvider
  >["runtime"];
  readonly chromeRevealed: boolean;
  readonly activeChatId: string | null;
  readonly embeddedContentPaddingTop?: number;
  readonly newChatEntry: number;
  readonly notice: React.ComponentProps<typeof Thread>["notice"];
  readonly waitingAction: React.ComponentProps<typeof Thread>["waitingAction"];
  readonly onlyTextQuestionsPending: boolean;
  readonly needsSignup: boolean;
  readonly computerSheetRef: RefObject<BottomSheetModalRef | null>;
  readonly computerOpen: boolean;
  readonly setComputerOpen: (open: boolean) => void;
  readonly flushPendingCanvas: () => void;
  readonly openEditableFromComputer: (file: ComputerEditableOpen) => void;
  readonly agentSettingsOpen: boolean;
  readonly setAgentSettingsOpen: (open: boolean) => void;
  readonly activeCustomAgent: CustomAgentRef | null;
  readonly setActiveCustomAgent: (agent: CustomAgentRef | null) => void;
  readonly activeBuiltinSpecialistKey: string | null;
  readonly answerInteraction: (response: {
    readonly interactionId: string;
    readonly optionId?: string;
    readonly text?: string;
  }) => Promise<void>;
  readonly costOpen: boolean;
  readonly setCostOpen: (open: boolean) => void;
  readonly projectPickerOpen: boolean;
  readonly setProjectPickerOpen: (open: boolean) => void;
  readonly projectPickWaiter: RefObject<{
    resolve: (id: string) => void;
    reject: (error: Error) => void;
  } | null>;
  readonly setActiveProjectId: (projectId: string | null) => void;
  readonly setChatProject: (
    chatId: string,
    projectId: string | null,
  ) => Promise<void>;
  readonly signupOpen: boolean;
  readonly setSignupOpen: (open: boolean) => void;
  readonly composerBottomExtra?: number;
};

/** Runtime providers, thread, computer sheet, and chat overlays. */
export function ChatScreenBody(props: ChatScreenBodyProps) {
  const {
    billingReady,
    markBillingReady,
    events,
    conversation,
    waitKind,
    runtime,
    chromeRevealed,
    activeChatId,
    embeddedContentPaddingTop,
    newChatEntry,
    notice,
    waitingAction,
    onlyTextQuestionsPending,
    needsSignup,
    computerSheetRef,
    computerOpen,
    setComputerOpen,
    flushPendingCanvas,
    openEditableFromComputer,
    agentSettingsOpen,
    setAgentSettingsOpen,
    activeCustomAgent,
    setActiveCustomAgent,
    activeBuiltinSpecialistKey,
    answerInteraction,
    costOpen,
    setCostOpen,
    projectPickerOpen,
    setProjectPickerOpen,
    projectPickWaiter,
    setActiveProjectId,
    setChatProject,
    signupOpen,
    setSignupOpen,
    composerBottomExtra = 0,
  } = props;

  return (
    <View style={{ flex: 1 }}>
      {!billingReady ? (
        <BillingGateScreen onReady={markBillingReady} />
      ) : (
        <EveEventsProvider events={events}>
          <SubagentRunsProvider>
            <ConversationProvider conversation={conversation} waitKind={waitKind}>
              <SubagentInspectProvider>
                <AssistantRuntimeProvider runtime={runtime}>
                  <EveAuthorization />
                  <OfflineBanner />
                  <Thread
                    autoFocus={false}
                    chromeRevealed={chromeRevealed}
                    conversationId={activeChatId}
                    contentPaddingTop={embeddedContentPaddingTop}
                    focusNewChatKey={newChatEntry}
                    components={{ Welcome: ChatEmptyOverview }}
                    notice={notice}
                    waitingAction={waitingAction}
                    textReplyPending={onlyTextQuestionsPending}
                    signupBlocked={needsSignup}
                    composerBottomExtra={composerBottomExtra}
                  />
                  <BottomSheetModal
                    ref={computerSheetRef}
                    snapPoints={[...COMPUTER_SHEET_SNAP_POINTS]}
                    enablePanDownToClose
                    onChange={(index) => {
                      const open = index >= 0;
                      setComputerOpen(open);
                      if (!open) flushPendingCanvas();
                    }}
                    onClose={() => {
                      setComputerOpen(false);
                      flushPendingCanvas();
                    }}
                  >
                    <BottomSheetView style={{ flex: 1 }}>
                      <ComputerPanel
                        visible={computerOpen}
                        onOpenEditableFile={openEditableFromComputer}
                      />
                    </BottomSheetView>
                  </BottomSheetModal>
                  <FileCanvas />
                </AssistantRuntimeProvider>
                <AgentSettingsModal
                  open={agentSettingsOpen && Boolean(activeCustomAgent)}
                  agent={activeCustomAgent}
                  onClose={() => setAgentSettingsOpen(false)}
                  onSaved={setActiveCustomAgent}
                  onDeleted={() => {
                    setActiveCustomAgent(null);
                    setAgentSettingsOpen(false);
                    if (router.canGoBack()) router.back();
                    else router.navigate("/");
                  }}
                />
                <SpecialistSettingsSheet
                  open={
                    agentSettingsOpen &&
                    !activeCustomAgent &&
                    Boolean(activeBuiltinSpecialistKey)
                  }
                  slug={activeBuiltinSpecialistKey ?? ""}
                  onClose={() => setAgentSettingsOpen(false)}
                />
                <SubagentInspectHost onAnswer={answerInteraction} />
                <ThreadCostDrawer open={costOpen} onClose={() => setCostOpen(false)} />
                <ProjectPickerModal
                  open={projectPickerOpen}
                  onClose={() => {
                    setProjectPickerOpen(false);
                    const waiter = projectPickWaiter.current;
                    projectPickWaiter.current = null;
                    waiter?.reject(new Error("Project picker closed."));
                  }}
                  onSelect={(project) => {
                    setActiveProjectId(project.id);
                    if (activeChatId) {
                      void setChatProject(activeChatId, project.id).catch(() => {});
                    }
                    const waiter = projectPickWaiter.current;
                    projectPickWaiter.current = null;
                    waiter?.resolve(project.id);
                  }}
                />
                <SignupSheet
                  open={signupOpen}
                  onClose={() => setSignupOpen(false)}
                />
              </SubagentInspectProvider>
            </ConversationProvider>
          </SubagentRunsProvider>
        </EveEventsProvider>
      )}
    </View>
  );
}

function SubagentInspectHost({
  onAnswer,
}: {
  readonly onAnswer: (response: {
    readonly interactionId: string;
    readonly optionId?: string;
    readonly text?: string;
  }) => Promise<void>;
}) {
  const { target, close } = useSubagentInspect();
  const { conversation } = useChatConversation();
  const liveTarget = useMemo(() => {
    if (!target) return null;
    const agent =
      (target.callId
        ? agentForCall(conversation.agents, target.callId)
        : undefined) ??
      (target.sessionId
        ? conversation.agents?.[target.sessionId]
        : undefined) ??
      target.agent;
    return { ...target, agent };
  }, [target, conversation.agents]);
  const handleAnswer = useCallback(
    async (response: {
      readonly interactionId: string;
      readonly optionId?: string;
      readonly text?: string;
    }) => {
      await onAnswer(response);
      close();
    },
    [onAnswer, close],
  );
  return (
    <SubagentTranscriptSheet
      target={liveTarget}
      onClose={close}
      onAnswer={handleAnswer}
    />
  );
}
