import {
  createElement,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type Dispatch,
  type ReactElement,
  type RefObject,
  type SetStateAction,
} from "react";
import { Alert, Platform } from "react-native";
import { router, useNavigation } from "expo-router";
import { useQueryClient } from "@tanstack/react-query";
import * as Haptics from "expo-haptics";
import { type BottomSheetModal as BottomSheetModalRef } from "@expo/ui/community/bottom-sheet";
import {
  AlignJustifyIcon,
  MonitorIcon,
  SquarePenIcon,
} from "lucide-react-native";

import { dismissKeyboard } from "@/components/shell/dismiss-keyboard";
import { usePearlDrawerOptional } from "@/components/navigation/drawer-context";
import { focusComposerInput } from "@/src/composer-input-focus";
import { type ScreenChromeAction } from "@/components/navigation/screen-chrome";
import {
  PEARL_IDENTITY_ACCENT,
  PEARL_MARK_HEIGHT_RATIO,
  ThreadIdentityMenu,
  type ThreadIdentityAgentOption,
} from "@/components/chat/thread-identity-menu";
import { getAgentMode } from "@/src/agent-mode";
import { fetchCustomAgents } from "@/src/custom-agents-client";
import {
  drawerProjectHref,
  overviewProjectHref,
  type ProjectEntryFrom,
} from "@/src/overview-ui";
import { builtinSpecialistBySlug } from "../../../lib/builtin-specialists/catalog";
import { isEditableCanvasPath } from "../../../lib/design/file-preview";
import { useWorkspace } from "@/src/workspace-context";
import { useChatList } from "@/src/chat-context";
import type { ActiveChatContextValue } from "@/src/chat-context";

export type UseChatScreenChromeInput = {
  readonly embedded: boolean;
  readonly chromeRevealed: boolean;
  readonly returnProjectId: string | null;
  readonly returnEntryFrom: ProjectEntryFrom | undefined;
  readonly isAnonymous: boolean;
  readonly billingReady: boolean;
  readonly activeChatId: ActiveChatContextValue["activeChatId"];
  readonly activeProjectId: ActiveChatContextValue["activeProjectId"];
  readonly setActiveProjectId: ActiveChatContextValue["setActiveProjectId"];
  readonly activeCustomAgent: ActiveChatContextValue["activeCustomAgent"];
  readonly activeBuiltinSpecialistKey: ActiveChatContextValue["activeBuiltinSpecialistKey"];
  readonly newChatEntry: ActiveChatContextValue["newChatEntry"];
  readonly newChat: ActiveChatContextValue["newChat"];
  readonly selectChat: ActiveChatContextValue["selectChat"];
};

export type UseChatScreenChromeResult = {
  // Computer sheet
  readonly computerSheetRef: RefObject<BottomSheetModalRef | null>;
  readonly computerOpen: boolean;
  readonly setComputerOpen: Dispatch<SetStateAction<boolean>>;
  readonly flushPendingCanvas: () => void;
  readonly openEditableFromComputer: (file: {
    readonly id?: string;
    readonly path: string;
    readonly content: string;
  }) => void;
  // Agent settings / cost / signup / project picker sheets
  readonly agentSettingsOpen: boolean;
  readonly setAgentSettingsOpen: Dispatch<SetStateAction<boolean>>;
  readonly costOpen: boolean;
  readonly setCostOpen: Dispatch<SetStateAction<boolean>>;
  readonly signupOpen: boolean;
  readonly setSignupOpen: Dispatch<SetStateAction<boolean>>;
  readonly projectPickerOpen: boolean;
  readonly setProjectPickerOpen: Dispatch<SetStateAction<boolean>>;
  readonly projectPickWaiter: RefObject<{
    resolve: (projectId: string) => void;
    reject: (reason?: unknown) => void;
  } | null>;
  /** Plan mode needs a project: resolves immediately or opens the picker. */
  readonly ensureProjectForPlanMode: () => Promise<string | null>;
  // Chrome
  readonly titleSlot: ReactElement;
  readonly chromeActions: readonly ScreenChromeAction[];
  readonly leaveToReturnProject: () => void;
};

export function useChatScreenChrome({
  embedded,
  chromeRevealed,
  returnProjectId,
  returnEntryFrom,
  isAnonymous,
  billingReady,
  activeChatId,
  activeProjectId,
  setActiveProjectId,
  activeCustomAgent,
  activeBuiltinSpecialistKey,
  newChatEntry,
  newChat,
  selectChat,
}: UseChatScreenChromeInput): UseChatScreenChromeResult {
  const { deleteChat, setChatProject } = useChatList();
  const { setChatId, tabs, preferDetail, canvasOpen, openFile } =
    useWorkspace();
  const [computerOpen, setComputerOpen] = useState(false);
  const [agentSettingsOpen, setAgentSettingsOpen] = useState(false);
  const [switchableAgents, setSwitchableAgents] = useState<
    readonly ThreadIdentityAgentOption[]
  >([]);
  const computerSheetRef = useRef<BottomSheetModalRef>(null);
  const [signupOpen, setSignupOpen] = useState(false);
  const tabCountRef = useRef(tabs.length);
  const navigation = useNavigation();
  // Defer new-chat autofocus until the stack push finishes so keyboard +
  // composer morph do not fight the transition. Embedded Pearl tab skips this.
  const [, setNavSettled] = useState(embedded);
  /** Queued while the Computer sheet closes — RN Modal can't beat the sheet. */
  const pendingCanvasRef = useRef<{
    readonly id?: string;
    readonly path: string;
    readonly content: string;
  } | null>(null);

  const presentComputer = useCallback(() => {
    dismissKeyboard();
    computerSheetRef.current?.present();
    setComputerOpen(true);
  }, []);

  const dismissComputer = useCallback(() => {
    computerSheetRef.current?.dismiss();
    setComputerOpen(false);
  }, []);

  const flushPendingCanvas = useCallback(() => {
    const pending = pendingCanvasRef.current;
    if (!pending) return;
    pendingCanvasRef.current = null;
    openFile({
      id: pending.id,
      path: pending.path,
      content: pending.content,
      openCanvas: true,
    });
  }, [openFile]);

  const openEditableFromComputer = useCallback(
    (file: {
      readonly id?: string;
      readonly path: string;
      readonly content: string;
    }) => {
      pendingCanvasRef.current = file;
      dismissComputer();
      // Fallback if the sheet never reports close (already dismissed, etc.).
      setTimeout(() => {
        flushPendingCanvas();
      }, 450);
    },
    [dismissComputer, flushPendingCanvas],
  );

  useEffect(() => {
    setChatId(activeChatId);
  }, [activeChatId, setChatId]);

  // New chat + custom-agent threads: load agents so the identity pill can switch.
  const allowAgentSwitch =
    !isAnonymous && (activeChatId === null || Boolean(activeCustomAgent));
  useEffect(() => {
    if (!allowAgentSwitch || !billingReady) {
      setSwitchableAgents([]);
      return;
    }
    let cancelled = false;
    void fetchCustomAgents()
      .then((rows) => {
        if (cancelled) return;
        setSwitchableAgents(
          rows.map((agent) => ({
            id: agent.id,
            name: agent.name,
            accent: agent.accent,
            markShape: agent.markShape,
            markTalk: agent.markTalk,
            markBrows: agent.markBrows,
            markGaze: agent.markGaze,
            chatId: agent.chatId,
          })),
        );
      })
      .catch(() => {
        if (!cancelled) setSwitchableAgents([]);
      });
    return () => {
      cancelled = true;
    };
  }, [allowAgentSwitch, billingReady, activeCustomAgent?.id, newChatEntry]);

  useEffect(() => {
    if (!isAnonymous && signupOpen) setSignupOpen(false);
  }, [isAnonymous, signupOpen]);

  useEffect(() => {
    if (embedded) {
      setNavSettled(true);
      return;
    }
    // Only gate the new-chat autofocus path.
    if (!(Platform.OS === "ios" && activeChatId === null && chromeRevealed)) {
      return;
    }
    setNavSettled(false);
    let settled = false;
    const markSettled = () => {
      if (settled) return;
      settled = true;
      setNavSettled(true);
    };
    const unsub = navigation.addListener(
      "transitionEnd" as never,
      ((event: { data?: { closing?: boolean } }) => {
        if (event?.data?.closing) return;
        markSettled();
      }) as never,
    );
    // No animation / missed event: still focus after a beat.
    const fallback = setTimeout(markSettled, 450);
    return () => {
      unsub();
      clearTimeout(fallback);
    };
  }, [embedded, navigation, activeChatId, chromeRevealed, newChatEntry]);

  // Auto-present Computer for browser/non-text tabs. Text write_file claims
  // stay as an inline Writing card until the user opens the canvas. Project-
  // linked Pearl threads keep sandbox on Sources — never open Computer there.
  useEffect(() => {
    const prev = tabCountRef.current;
    tabCountRef.current = tabs.length;
    if (activeProjectId) {
      if (computerOpen) dismissComputer();
      return;
    }
    if (prev === 0 && tabs.length > 0) {
      if (canvasOpen) {
        dismissComputer();
        return;
      }
      const onlyEditableFiles = tabs.every(
        (tab) => tab.kind === "file" && isEditableCanvasPath(tab.path),
      );
      if (onlyEditableFiles) return;
      presentComputer();
    } else if (tabs.length === 0 && prev > 0) {
      dismissComputer();
    }
  }, [
    activeProjectId,
    canvasOpen,
    computerOpen,
    dismissComputer,
    presentComputer,
    tabs,
  ]);

  // Chat-launched non-editable opens surface the Computer sheet.
  useEffect(() => {
    if (!preferDetail || activeProjectId) return;
    presentComputer();
  }, [activeProjectId, preferDetail, presentComputer]);

  // Editable canvas owns the screen — tuck Computer away.
  useEffect(() => {
    if (!canvasOpen) return;
    dismissComputer();
  }, [canvasOpen, dismissComputer]);

  const projectPickWaiter = useRef<{
    resolve: (projectId: string) => void;
    reject: (reason?: unknown) => void;
  } | null>(null);
  const [costOpen, setCostOpen] = useState(false);
  const [projectPickerOpen, setProjectPickerOpen] = useState(false);

  const [projectLabel, setProjectLabel] = useState<string | null>(null);
  const queryClient = useQueryClient();

  useEffect(() => {
    if (!activeProjectId) {
      setProjectLabel(null);
      return;
    }
    let cancelled = false;
    void Promise.all([
      import("@/src/projects-client"),
      import("@/src/query-client"),
    ])
      .then(([{ fetchProjects }, { DOMAIN_LIST_STALE_MS, queryKeys }]) =>
        queryClient.ensureQueryData({
          queryKey: queryKeys.projects,
          queryFn: fetchProjects,
          staleTime: DOMAIN_LIST_STALE_MS,
        }),
      )
      .then((projects) => {
        if (cancelled) return;
        setProjectLabel(
          projects.find((project) => project.id === activeProjectId)?.name ??
            "Project",
        );
      })
      .catch(() => {
        if (!cancelled) setProjectLabel("Project");
      });
    return () => {
      cancelled = true;
    };
  }, [activeProjectId, queryClient]);

  const openProjectPicker = useCallback(() => {
    setProjectPickerOpen(true);
  }, []);

  const ensureProjectForPlanMode = useCallback(async (): Promise<string | null> => {
    if (getAgentMode() !== "plan") return activeProjectId;
    if (activeProjectId) return activeProjectId;
    return new Promise<string>((resolve, reject) => {
      projectPickWaiter.current = { resolve, reject };
      setProjectPickerOpen(true);
    });
  }, [activeProjectId]);

  const openCost = useCallback(() => {
    dismissKeyboard();
    setCostOpen(true);
  }, []);

  const performDelete = useCallback(() => {
    if (!activeChatId) return;
    void deleteChat(activeChatId).catch(() => {
      Alert.alert("Could not delete", "Check your connection and try again.");
    });
  }, [activeChatId, deleteChat]);

  const confirmDelete = useCallback(() => {
    if (!activeChatId) return;
    Alert.alert(
      "Delete thread?",
      "This cannot be undone.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Delete",
          style: "destructive",
          onPress: performDelete,
        },
      ],
    );
  }, [activeChatId, performDelete]);

  const clearProject = useCallback(() => {
    setActiveProjectId(null);
    if (activeChatId) {
      void setChatProject(activeChatId, null).catch(() => {});
    }
  }, [activeChatId, setActiveProjectId, setChatProject]);

  const drawer = usePearlDrawerOptional();
  const historyOpen = drawer?.open ?? false;

  const toggleComputer = useCallback(() => {
    if (computerOpen) dismissComputer();
    else presentComputer();
  }, [computerOpen, dismissComputer, presentComputer]);
  const openCompose = useCallback(() => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    dismissComputer();
    // Leave the pushed thread and open empty-home compose (New Chat title).
    drawer?.notifyChatSelectedFromDrawer({ tab: "pearl" });
    newChat();
    requestAnimationFrame(() => {
      router.navigate("/");
      setTimeout(() => focusComposerInput(), 60);
      setTimeout(() => focusComposerInput(), 160);
    });
  }, [dismissComputer, drawer, newChat]);

  const leaveToReturnProject = useCallback(() => {
    if (!returnProjectId) {
      if (router.canGoBack()) router.back();
      else router.navigate("/");
      return;
    }
    if (returnEntryFrom === "drawer") {
      router.navigate(drawerProjectHref(returnProjectId));
      return;
    }
    if (router.canGoBack()) {
      router.back();
      return;
    }
    router.navigate(overviewProjectHref(returnProjectId));
  }, [returnEntryFrom, returnProjectId]);
  const openHistory = useCallback(() => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    if (drawer) {
      drawer.openSidebar();
      return;
    }
    router.navigate("/history");
  }, [drawer]);
  const openAgentSettings = useCallback(() => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setAgentSettingsOpen(true);
  }, []);
  const selectPearlAgent = useCallback(() => {
    if (
      activeCustomAgent == null &&
      activeBuiltinSpecialistKey == null &&
      activeChatId === null
    ) {
      return;
    }
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    newChat();
  }, [activeBuiltinSpecialistKey, activeChatId, activeCustomAgent, newChat]);
  const selectCustomAgent = useCallback(
    (agent: ThreadIdentityAgentOption) => {
      if (activeCustomAgent?.id === agent.id) return;
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(
        () => {},
      );
      void selectChat(agent.chatId);
    },
    [activeCustomAgent?.id, selectChat],
  );
  const specialistLabel =
    builtinSpecialistBySlug(activeBuiltinSpecialistKey)?.label ?? null;
  const projectAsTitle =
    Boolean(activeProjectId) &&
    !activeCustomAgent &&
    !specialistLabel &&
    Boolean(projectLabel);

  const titleSlot = useMemo(
    () =>
      createElement(ThreadIdentityMenu, {
        name: projectAsTitle
          ? projectLabel!
          : (activeCustomAgent?.name ?? specialistLabel ?? "Pearl"),
        accent: activeCustomAgent?.accent ?? PEARL_IDENTITY_ACCENT,
        markShape: activeCustomAgent?.markShape,
        markTalk: activeCustomAgent?.markTalk,
        markBrows: activeCustomAgent?.markBrows,
        markGaze: activeCustomAgent?.markGaze,
        heightRatio: activeCustomAgent ? undefined : PEARL_MARK_HEIGHT_RATIO,
        projectAsTitle,
        projectLabel,
        hasProject: Boolean(activeProjectId),
        canManageThread: Boolean(activeChatId),
        showAgentSettings:
          Boolean(activeCustomAgent) || Boolean(activeBuiltinSpecialistKey),
        onAgentSettings:
          activeCustomAgent || activeBuiltinSpecialistKey
            ? openAgentSettings
            : undefined,
        onAddOrChangeProject: openProjectPicker,
        onRemoveProject: clearProject,
        onViewCost: openCost,
        onDelete: confirmDelete,
        allowAgentSwitch:
          allowAgentSwitch && !projectAsTitle && !specialistLabel,
        agents: switchableAgents,
        currentAgentId: activeCustomAgent?.id ?? null,
        onSelectPearl: selectPearlAgent,
        onSelectAgent: selectCustomAgent,
      }),
    [
      activeChatId,
      activeCustomAgent,
      activeProjectId,
      allowAgentSwitch,
      clearProject,
      confirmDelete,
      openAgentSettings,
      openCost,
      openProjectPicker,
      projectAsTitle,
      projectLabel,
      selectCustomAgent,
      selectPearlAgent,
      specialistLabel,
      switchableAgents,
    ],
  );
  const chromeActions = useMemo((): readonly ScreenChromeAction[] => {
    // Custom agents hide thread chrome; project-linked Pearl hides Computer only
    // (sandbox lives on the project Sources tab). Came-from-project hides history.
    const hideThreadActions =
      !activeChatId ||
      Boolean(activeCustomAgent) ||
      Boolean(activeBuiltinSpecialistKey);
    const hideComputer =
      hideThreadActions || Boolean(activeProjectId);
    const hideHistory =
      historyOpen ||
      Boolean(activeCustomAgent) ||
      Boolean(activeBuiltinSpecialistKey) ||
      Boolean(returnProjectId);
    return [
      {
        label: "Open history",
        systemImage: "line.3.horizontal",
        icon: AlignJustifyIcon,
        onPress: openHistory,
        hidden: hideHistory,
      },
      {
        label: "New chat",
        systemImage: "square.and.pencil",
        icon: SquarePenIcon,
        onPress: openCompose,
        separateBackground: true,
        hidden: hideThreadActions,
      },
      {
        type: "spacer",
        width: 8,
        hidden: hideComputer,
      },
      {
        label: "Computer",
        systemImage: "desktopcomputer",
        icon: MonitorIcon,
        onPress: toggleComputer,
        selected: computerOpen,
        hidden: hideComputer,
      },
    ];
  }, [
    activeBuiltinSpecialistKey,
    activeChatId,
    activeCustomAgent,
    activeProjectId,
    computerOpen,
    historyOpen,
    openCompose,
    openHistory,
    returnProjectId,
    toggleComputer,
  ]);

  return {
    computerSheetRef,
    computerOpen,
    setComputerOpen,
    flushPendingCanvas,
    openEditableFromComputer,
    agentSettingsOpen,
    setAgentSettingsOpen,
    costOpen,
    setCostOpen,
    signupOpen,
    setSignupOpen,
    projectPickerOpen,
    setProjectPickerOpen,
    projectPickWaiter,
    ensureProjectForPlanMode,
    titleSlot,
    chromeActions,
    leaveToReturnProject,
  };
}
