import { useCallback, useMemo, useSyncExternalStore, type RefObject } from "react";
import { View } from "react-native";
import {
  BottomSheetModal,
  BottomSheetView,
  type BottomSheetModal as BottomSheetModalRef,
} from "@expo/ui/community/bottom-sheet";
import { AssistantRuntimeProvider } from "@assistant-ui/react-native";

import { EveAuthorization } from "@/components/assistant-ui/elements/authorization";
import { SubagentRunsProvider } from "@/components/assistant-ui/elements/task-card.aui";
import { Thread, type ThreadHistory } from "@/components/assistant-ui/elements/thread.aui";
import { SubagentTranscriptSheet } from "@/components/assistant-ui/elements/subagent-transcript-sheet";
import {
  ChatEmptyOverview,
} from "@/components/home/track-screen";
import {
  ComputerPanel,
  type ComputerEditableOpen,
} from "@/components/chat/computer-panel";
import { FileCanvas } from "@/components/chat/file-canvas";
import { ProjectPickerModal } from "@/components/chat/project-picker-modal";
import { ThreadCostDrawer } from "@/components/chat/thread-cost-drawer";
import { SavedTranscript } from "@/components/history/saved-transcript";
import { useActiveChat } from "@/src/chat-context";
import { isPearlChat } from "@/lib/chat/pearl-phase";
import { getRemoteAgentSelection, subscribeRemoteAgentSelection } from "@/src/remote-agent-selection";
import { SignupSheet } from "@/components/auth/signup-sheet";
import { ComposerBillingNotice } from "@/components/chat/composer-billing-notice";
import { ChatActionContext, type PaidActionGate } from "@/src/chat/paid-action";
import { OfflineBanner, useHasOfflineBanner } from "@/components/shell/offline-banner";
import { EveEventsProvider } from "@/src/chat/eve-events";
import type { ChatOpenAnchor } from "@/src/chat/context-value";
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

const COMPUTER_SHEET_SNAP_POINTS = ["92%"] as const;
const CHAT_COMPONENTS = { Welcome: ChatEmptyOverview } as const;
const PEARL_CHAT_COMPONENTS = { ...CHAT_COMPONENTS, showPearl: true } as const;

export type ChatScreenBodyProps = {
  readonly gate: PaidActionGate;
  readonly events: readonly unknown[];
  readonly conversation: ChatConversation;
  readonly waitKind: PendingWaitKind | null;
  readonly runtime: React.ComponentProps<
    typeof AssistantRuntimeProvider
  >["runtime"];
  readonly chromeRevealed: boolean;
  readonly activeChatId: string | null;
  readonly openAnchor: ChatOpenAnchor | null;
  readonly threadContentPaddingTop: number;
  readonly newChatEntry: number;
  readonly history?: ThreadHistory | undefined;
  readonly notice: React.ComponentProps<typeof Thread>["notice"];
  readonly waitingAction: React.ComponentProps<typeof Thread>["waitingAction"];
  readonly onlyTextQuestionsPending: boolean;
  readonly computerSheetRef: RefObject<BottomSheetModalRef | null>;
  readonly computerOpen: boolean;
  readonly setComputerOpen: (open: boolean) => void;
  readonly flushPendingCanvas: () => void;
  readonly openEditableFromComputer: (file: ComputerEditableOpen) => void;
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
  readonly composerPlaceholder?: string;
};

/** Runtime providers, thread, computer sheet, and chat overlays. */
export function ChatScreenBody(props: ChatScreenBodyProps) {
  const { savedTranscript, activeCustomAgent } = useActiveChat();
  const remoteAgent = useSyncExternalStore(
    subscribeRemoteAgentSelection,
    getRemoteAgentSelection,
    getRemoteAgentSelection,
  );
  const hasOfflineBanner = useHasOfflineBanner();
  const {
    gate,
    events,
    conversation,
    waitKind,
    runtime,
    chromeRevealed,
    activeChatId,
    openAnchor,
    threadContentPaddingTop,
    newChatEntry,
    history,
    notice,
    waitingAction,
    onlyTextQuestionsPending,
    computerSheetRef,
    computerOpen,
    setComputerOpen,
    flushPendingCanvas,
    openEditableFromComputer,
    answerInteraction,
    costOpen,
    setCostOpen,
    projectPickerOpen,
    setProjectPickerOpen,
    projectPickWaiter: projectPickWaiterRef,
    setActiveProjectId,
    setChatProject,
    signupOpen,
    setSignupOpen,
    composerBottomExtra = 0,
    composerPlaceholder,
  } = props;

  const showOfflineBanner = hasOfflineBanner && gate.block !== "offline";
  // Home's header is transparent. Apply its inset once, above the first
  // visible element, whether that's the sync banner or the transcript.
  const transcriptTop = showOfflineBanner ? 8 : threadContentPaddingTop;

  return (
    <View style={{ flex: 1 }}>
      <ChatActionContext.Provider value={gate}>
        <EveEventsProvider events={events}>
          <SubagentRunsProvider>
            <ConversationProvider conversation={conversation} waitKind={waitKind}>
              <SubagentInspectProvider>
                <AssistantRuntimeProvider runtime={runtime}>
                  <EveAuthorization />
                  {showOfflineBanner && (
                    <View style={{ paddingTop: threadContentPaddingTop }}>
                      <OfflineBanner />
                    </View>
                  )}
                  {savedTranscript ? (
                    <SavedTranscript top={transcriptTop} />
                  ) : <Thread
                    autoFocus={false}
                    chromeRevealed={chromeRevealed}
                    conversationId={activeChatId}
                    openAnchor={openAnchor}
                    contentPaddingTop={transcriptTop}
                    focusNewChatKey={newChatEntry}
                    components={isPearlChat(activeCustomAgent, remoteAgent) ? PEARL_CHAT_COMPONENTS : CHAT_COMPONENTS}
                    history={history}
                    notice={notice}
                    waitingAction={waitingAction}
                    textReplyPending={onlyTextQuestionsPending}
                    signupBlocked={gate.block === "signup"}
                    composerNotice={
                      gate.block ? (
                        <ComposerBillingNotice
                          gate={gate}
                          onSignup={() => setSignupOpen(true)}
                        />
                      ) : null
                    }
                    composerBottomExtra={composerBottomExtra}
                    composerPlaceholder={composerPlaceholder}
                  />}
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
                <SubagentInspectHost onAnswer={answerInteraction} />
                <ThreadCostDrawer open={costOpen} onClose={() => setCostOpen(false)} />
                <ProjectPickerModal
                  open={projectPickerOpen}
                  onClose={() => {
                    setProjectPickerOpen(false);
                    const waiter = projectPickWaiterRef.current;
                    projectPickWaiterRef.current = null;
                    waiter?.reject(new Error("Project picker closed."));
                  }}
                  onSelect={(project) => {
                    setActiveProjectId(project.id);
                    if (activeChatId) {
                      void setChatProject(activeChatId, project.id).catch(() => {});
                    }
                    const waiter = projectPickWaiterRef.current;
                    projectPickWaiterRef.current = null;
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
      </ChatActionContext.Provider>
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
