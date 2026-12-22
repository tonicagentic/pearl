import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type Dispatch,
  type RefObject,
  type SetStateAction,
} from "react";
import { Platform, type ImageSourcePropType } from "react-native";
import { router, useNavigation } from "expo-router";
import * as Haptics from "expo-haptics";
import { type BottomSheetModal as BottomSheetModalRef } from "@expo/ui/community/bottom-sheet";
import {
  ComputerIcon,
  DrawerMenuIcon,
  MoreHorizontalIcon,
  NewChatIcon,
} from "@/components/ui/icons";

import { dismissKeyboard } from "@/components/shell/dismiss-keyboard";
import { DRAWER_TOOLBAR_ICON } from "@/components/navigation/drawer-button";
import { usePearlDrawerOptional } from "@/components/navigation/drawer-context";
import { focusComposerInput } from "@/src/composer-input-focus";
import { type ScreenChromeAction } from "@/components/navigation/screen-chrome";
import {
  getEphemeralMode,
  subscribeEphemeralMode,
} from "@/src/ephemeral-mode";
import { getAgentMode } from "@/src/agent-mode";
import {
  drawerProjectHref,
  overviewProjectHref,
  type ProjectEntryFrom,
} from "@/src/overview-ui";
import { isEditableCanvasPath } from "../../../lib/design/file-preview";
import { chatChromeActionVisibility } from "@/src/chat/chat-presentation";
import { useWorkspace } from "@/src/workspace-context";
import { tabOwnedHref } from "@/src/tab-owned-href";
import type { ActiveChatContextValue } from "@/src/chat-context";

// The iOS toolbar tints the 24pt Computer master as a native template image.
const COMPUTER_TOOLBAR_ICON: ImageSourcePropType = require("../../assets/computer.png");

export type UseChatScreenChromeInput = {
  readonly embedded: boolean;
  readonly chromeRevealed: boolean;
  readonly returnProjectId: string | null;
  readonly returnEntryFrom: ProjectEntryFrom | undefined;
  readonly isAnonymous: boolean;
  readonly activeChatId: ActiveChatContextValue["activeChatId"];
  readonly activeTitle?: string;
  readonly activeProjectId: ActiveChatContextValue["activeProjectId"];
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
  readonly title: string;
  readonly detailsOpen: boolean;
  readonly setDetailsOpen: Dispatch<SetStateAction<boolean>>;
  readonly chromeActions: readonly ScreenChromeAction[];
  readonly leaveToReturnProject: () => void;
};

export function useChatScreenChrome({
  embedded,
  chromeRevealed,
  returnProjectId,
  returnEntryFrom,
  isAnonymous,
  activeChatId,
  activeTitle,
  activeProjectId,
  newChatEntry,
  newChat,
}: UseChatScreenChromeInput): UseChatScreenChromeResult {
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
  const [detailsOpen, setDetailsOpen] = useState(false);

  const ensureProjectForPlanMode = useCallback(async (): Promise<string | null> => {
    if (getAgentMode() !== "plan") return activeProjectId;
    if (activeProjectId) return activeProjectId;
    return new Promise<string>((resolve, reject) => {
      projectPickWaiter.current = { resolve, reject };
      setProjectPickerOpen(true);
    });
  }, [activeProjectId]);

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
    newChat();
    requestAnimationFrame(() => {
      router.navigate(tabOwnedHref("/") as never);
      setTimeout(() => focusComposerInput(), 60);
      setTimeout(() => focusComposerInput(), 160);
    });
  }, [dismissComputer, drawer, newChat]);

  const leaveToReturnProject = useCallback(() => {
    if (!returnProjectId) {
      if (router.canGoBack()) router.back();
      else router.navigate(tabOwnedHref("/") as never);
      return;
    }
    if (returnEntryFrom === "drawer") {
      router.navigate(tabOwnedHref(drawerProjectHref(returnProjectId)) as never);
      return;
    }
    if (router.canGoBack()) {
      router.back();
      return;
    }
    router.navigate(tabOwnedHref(overviewProjectHref(returnProjectId)) as never);
  }, [returnEntryFrom, returnProjectId]);
  const openHistory = useCallback(() => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    if (drawer) {
      drawer.openSidebar();
      return;
    }
    router.navigate(tabOwnedHref("/history") as never);
  }, [drawer]);
  const ephemeral = useSyncExternalStore(
    subscribeEphemeralMode,
    getEphemeralMode,
    getEphemeralMode,
  );
  const title = ephemeral
    ? "Temporary chat"
    : activeTitle?.trim() || "New chat";
  const openThreadDetails = useCallback(() => {
    dismissKeyboard();
    setDetailsOpen(true);
  }, []);
  const chromeActions = useMemo((): readonly ScreenChromeAction[] => {
    const { hideHistory, hideNewChat, hideComputer, hideComputerSpacer } =
      chatChromeActionVisibility({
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
      {
        label: "Thread details",
        systemImage: "ellipsis",
        icon: MoreHorizontalIcon,
        onPress: openThreadDetails,
        hidden: !activeChatId,
      },
    ];
  }, [
    activeChatId,
    activeProjectId,
    computerOpen,
    historyOpen,
    openCompose,
    openHistory,
    openThreadDetails,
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
    title,
    detailsOpen,
    setDetailsOpen,
    chromeActions,
    leaveToReturnProject,
  };
}
