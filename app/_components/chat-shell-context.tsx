"use client";

import { createContext, useContext, type ReactNode } from "react";
import { PearlCharacterProvider } from "@/components/pearl-character/provider";
import type { ChatListItem, SetupStatus, Viewer } from "@/lib/chat/types";

type ChatShellContextValue = {
  readonly activeChatId: string | null;
  readonly deleteChat: (chatId: string) => Promise<void>;
  readonly removeChat: (chatId: string) => void;
  readonly requestSignIn: (draft?: string) => void;
  readonly setActiveChatId: (chatId: string | null) => void;
  readonly setupStatus: SetupStatus;
  readonly touchChat: (chat: ChatListItem) => void;
  readonly updateChatTitle: (chatId: string, title: string) => void;
  readonly viewer: Viewer | null;
};

type SidebarOpenContextValue = {
  readonly desktopSidebarOpen: boolean;
  readonly setDesktopSidebarOpen: (open: boolean) => void;
};

const ChatShellContext = createContext<ChatShellContextValue | null>(null);
const SidebarOpenContext = createContext<SidebarOpenContextValue | null>(null);

export function ChatShellProvider({
  children,
  value,
}: {
  readonly children: ReactNode;
  readonly value: ChatShellContextValue;
}) {
  const { viewer, setupStatus } = value;
  const accountId = viewer && !viewer.isAnonymous && setupStatus.storageMode === "database"
    ? viewer.id
    : null;
  return (
    <ChatShellContext.Provider value={value}>
      <PearlCharacterProvider accountId={accountId}>
        {children}
      </PearlCharacterProvider>
    </ChatShellContext.Provider>
  );
}

export function SidebarOpenProvider({
  children,
  value,
}: {
  readonly children: ReactNode;
  readonly value: SidebarOpenContextValue;
}) {
  return (
    <SidebarOpenContext.Provider value={value}>
      {children}
    </SidebarOpenContext.Provider>
  );
}

export function useChatShell() {
  const value = useContext(ChatShellContext);

  if (!value) {
    throw new Error("useChatShell must be used inside AgentChatShell.");
  }

  return value;
}

export function useSidebarOpen() {
  const value = useContext(SidebarOpenContext);

  if (!value) {
    throw new Error("useSidebarOpen must be used inside AgentChatShell.");
  }

  return value;
}
