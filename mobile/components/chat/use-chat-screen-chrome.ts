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
import { Alert, Platform, type ImageSourcePropType } from "react-native";
import { router, useNavigation } from "expo-router";
import { useQueryClient } from "@tanstack/react-query";
import * as Haptics from "expo-haptics";
import { type BottomSheetModal as BottomSheetModalRef } from "@expo/ui/community/bottom-sheet";
import {
  ComputerIcon,
  DrawerMenuIcon,
  NewChatIcon,
} from "@/components/ui/icons";

import { dismissKeyboard } from "@/components/shell/dismiss-keyboard";
import { DRAWER_TOOLBAR_ICON } from "@/components/navigation/drawer-button";
import { usePearlDrawerOptional } from "@/components/navigation/drawer-context";
import { focusComposerInput } from "@/src/composer-input-focus";
import { type ScreenChromeAction } from "@/components/navigation/screen-chrome";
import {
  PEARL_IDENTITY_ACCENT,
  PEARL_MARK_HEIGHT_RATIO,
  ThreadIdentityMenu,
} from "@/components/chat/thread-identity-menu";
import { getAgentMode } from "@/src/agent-mode";
import {
  drawerProjectHref,
  overviewProjectHref,
  type ProjectEntryFrom,
} from "@/src/overview-ui";
import { isEditableCanvasPath } from "../../../lib/design/file-preview";
import {
  chatChromeActionVisibility,
  type ChatLane,
} from "@/src/chat/chat-lane";
import { useWorkspace } from "@/src/workspace-context";
import { useChatList } from "@/src/chat-context";
import type { ActiveChatContextValue } from "@/src/chat-context";

// The iOS toolbar tints the 24pt Computer master as a native template image.
const COMPUTER_TOOLBAR_ICON: ImageSourcePropType = require("../../assets/computer.png");

export type UseChatScreenChromeInput = {
  readonly embedded: boolean;
  readonly lane: ChatLane;
  readonly chromeRevealed: boolean;
  readonly returnProjectId: string | null;
  readonly returnEntryFrom: ProjectEntryFrom | undefined;
  readonly isAnonymous: boolean;
  readonly activeChatId: ActiveChatContextValue["activeChatId"];
  readonly activeTitle?: string;
  readonly activeProjectId: ActiveChatContextValue["activeProjectId"];
  readonly setActiveProjectId: ActiveChatContextValue["setActiveProjectId"];
  readonly newChatEntry: ActiveChatContextValue["newChatEntry"];
  readonly newChat: ActiveChatContextValue["newChat"];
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
  // Cost / signup / project picker sheets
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
  lane,
  chromeRevealed,
  returnProjectId,
  returnEntryFrom,
  isAnonymous,
  activeChatId,
  activeTitle,
  activeProjectId,
  setActiveProjectId,
  newChatEntry,
  newChat,
}: UseChatScreenChromeInput): UseChatScreenChromeResult {
  const { deleteChat, setChatProject } = useChatList();
  const { setChatId, tabs, preferDetail, canvasOpen, openFile } =
    useWorkspace();
  const [computerOpen, setComputerOpen] = useState(false);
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
    void deleteChat(activeChatId)
      .then(() => {
        void queryClient.invalidateQueries({ queryKey: ["jobs"] });
      })
      .catch(() => {
        Alert.alert("Could not delete", "Check your connection and try again.");
      });
  }, [activeChatId, deleteChat, queryClient]);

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
  const projectAsTitle = Boolean(activeProjectId) && Boolean(projectLabel);
  const displayTitle =
    projectAsTitle && projectLabel
      ? projectLabel
      : activeTitle && activeTitle !== "New chat"
        ? activeTitle
        : "Pearl";

  const titleSlot = useMemo(
    () =>
      createElement(ThreadIdentityMenu, {
        name: displayTitle,
        accent: PEARL_IDENTITY_ACCENT,
        heightRatio: PEARL_MARK_HEIGHT_RATIO,
        projectAsTitle,
        projectLabel,
        hasProject: Boolean(activeProjectId),
        canManageThread: Boolean(activeChatId),
        showAgentSettings: false,
        onAddOrChangeProject: openProjectPicker,
        onRemoveProject: clearProject,
        onViewCost: openCost,
        onDelete: confirmDelete,
        allowAgentSwitch: false,
      }),
    [
      activeChatId,
      activeProjectId,
      clearProject,
      confirmDelete,
      displayTitle,
      openCost,
      openProjectPicker,
      projectAsTitle,
      projectLabel,
    ],
  );
  const chromeActions = useMemo((): readonly ScreenChromeAction[] => {
    const { hideHistory, hideNewChat, hideComputer, hideComputerSpacer } =
      chatChromeActionVisibility({
        lane,
        activeChatId,
        activeProjectId,
        historyOpen,
        returnProjectId,
      });
    return [
      {
        label: "Open history",
        systemImage: DRAWER_TOOLBAR_ICON,
        icon: DrawerMenuIcon,
        onPress: openHistory,
        hidden: hideHistory,
      },
      {
        label: "New chat",
        systemImage: "square.and.pencil",
        icon: NewChatIcon,
        onPress: openCompose,
        separateBackground: true,
        hidden: hideNewChat,
      },
      {
        type: "spacer",
        width: 8,
        hidden: hideComputerSpacer,
      },
      {
        label: "Computer",
        systemImage: COMPUTER_TOOLBAR_ICON,
        icon: ComputerIcon,
        onPress: toggleComputer,
        selected: computerOpen,
        hidden: hideComputer,
      },
    ];
  }, [
    activeChatId,
    activeProjectId,
    computerOpen,
    historyOpen,
    lane,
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
