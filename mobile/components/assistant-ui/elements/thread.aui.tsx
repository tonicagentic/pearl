import { UserMessageAttachments } from "@/components/assistant-ui/elements/attachment.aui";
import {
  COMPOSER_EDGE,
  LIQUID_GLASS_SHADOW_DARK,
  LIQUID_GLASS_SHADOW_LIGHT,
} from "@/components/assistant-ui/elements/composer-morph";
import { useComposerChrome } from "@/components/assistant-ui/elements/composer-chrome";
import { ComposerOwnsHitlContext } from "@/components/assistant-ui/elements/composer-owns-hitl";
import {
  groupedIconButtonHitSlop,
  iconButtonClassName,
} from "@/components/assistant-ui/elements/icon-button";
import { LiquidGlassShell } from "@/components/ui/liquid-glass";
import { KeyboardController } from "@/src/keyboard-controller";
import { useKeyboardCovered } from "@/src/keyboard-motion";
import { usePearlCardBackground } from "@/src/navigation-theme";
import { useCSSVariable } from "uniwind";
import { File } from "@/components/assistant-ui/elements/file";
import { useIsFocused } from "expo-router";
import { ThreadFollowupSuggestions } from "@/components/assistant-ui/elements/follow-up-suggestions.aui";
import { Image } from "@/components/assistant-ui/elements/image";
import {
  IosKeyboardLayout,
  KeyboardHeightContext,
} from "@/components/assistant-ui/elements/ios-keyboard-layout.aui";
import { AssistantInlineText } from "@/components/json-render/chat-json-render";
import { MarkdownText } from "@/components/assistant-ui/elements/markdown-text";
import { copyableTextFromMessageText } from "../../../../lib/json-render/inline-spec";
import {
  SessionTimelineSegment,
  isDrivePreviewTool,
  isTimelineToolCall,
  lastTimelineBlockIndex,
  splitAssistantBlocks,
  type AssistantMessagePart,
} from "@/components/assistant-ui/elements/session-timeline";
import { SessionTodoList } from "@/components/assistant-ui/elements/todo-list";
import { TaskGroup, DELEGATION_TOOLS } from "@/components/assistant-ui/elements/task-card.aui";
import { AssistantThinking } from "@/components/assistant-ui/elements/assistant-thinking";
import { MessageSources } from "@/components/assistant-ui/elements/citation";
import {
  QuoteSelectionProvider,
  SaveQuoteAction,
  SelectionBookmarkBridge,
} from "@/components/assistant-ui/elements/quote-selection";
import {
  BOOT_CHROME_RISE_PX,
  ShimmerLabel,
  UserMessageDropIn,
  actionBarEnter,
  bootRiseEnter,
  inkButton,
  useAnnounce,
  useMotion,
  webLiveRegion,
} from "@/components/assistant-ui/elements/surfaces";
import {
  BOOT_BOTTOM_CHROME_DELAY_MS,
  useBootEntrance,
} from "@/components/shell/boot-entrance";
import { MessageFileToolClaims } from "@/components/assistant-ui/elements/file-tool-claim";
import { ToolFallback } from "@/components/assistant-ui/elements/tool-fallback";
import { TypingIndicator } from "@/components/assistant-ui/elements/typing-indicator";
import { ThreadEdgeFades } from "@/components/assistant-ui/elements/thread-edge-fades";
import { HOME_TAB_BAR_FADE } from "@/components/home/home-tab-bar";
import { homeChatFrostSolidCenteredOnComposer } from "@/components/home/home-tab-bar-layout";
import { ProjectMentionChip } from "@/components/assistant-ui/elements/composer-project-mention";
import { ComposerDock } from "@/components/assistant-ui/elements/thread-composer.aui";
import { WalkthroughHost } from "@/components/home/home-walkthrough";
import {
  EMPTY_THREAD_COMPONENTS,
  ThreadComponentsContext,
  type ThreadComponents,
  type ThreadGroupPart,
} from "@/components/assistant-ui/elements/thread-components-context";
import { type WaitingAction } from "@/components/assistant-ui/elements/waiting-action-card";
import { ConnectionState } from "@/components/assistant-ui/elements/connection-state";
import { ConnectionCards } from "./connection-cards";
import type { ChatOpenAnchor } from "@/src/chat/context-value";
import { ErrorState } from "@/components/assistant-ui/elements/error-state";
import { isAssistantFooterVisible } from "@/src/chat/chat-presentation";
import {
  formatMessageDay,
  formatMessageTime,
  shouldShowDaySeparator,
} from "../../../../lib/chat/message-day";
import {
  parseDirectiveSegments,
  plainTextFromDirectives,
} from "../../../../lib/chat/project-mentions";
import { isTaskNotification } from "@/src/message-projection";
import type { ThreadFooterNotice } from "@/src/chat/thread-notice";
import {
  createThreadFollow,
  firstUnreadMessageId,
  followEndOffset,
  isLiveTrailingUserMessage,
  isTurnAnchorEligible,
  turnRunwayHeight,
} from "@/src/chat/thread-follow";
import { useActiveChat } from "@/src/chat-context";
import {
  getPendingSeedMessage,
  subscribePendingSeedMessage,
  takePendingSeedMessage,
} from "@/src/pending-seed-message";
import { takePendingQuoteScroll } from "@/src/pending-quote-scroll";
import { Icon } from "@/components/ui/icon";
import { cn } from "@/lib/utils";
import {
  ActionBarPrimitive,
  AuiIf,
  type AssistantState,
  BranchPickerPrimitive,
  ComposerPrimitive,
  MessagePrimitive,
  ThreadPrimitive,
  type TextMessagePartComponent,
  type ThreadMessage as ThreadMessageType,
  type ToolCallMessagePartComponent,
  useAui,
  useAuiState,
} from "@assistant-ui/react-native";
import * as Clipboard from "expo-clipboard";
import * as Haptics from "expo-haptics";
import {
  ArrowDownIcon,
  AudioLinesIcon,
  CheckIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  CopyIcon,
  MicIcon,
  PhoneIcon,
} from "@/components/ui/icons";
import {
  type ComponentRef,
  createContext,
  createRef,
  type FC,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import {
  AccessibilityInfo,
  type FlatList,
  type FlatListProps,
  KeyboardAvoidingView,
  type LayoutChangeEvent,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  Platform,
  Pressable,
  StyleSheet,
  useColorScheme,
  View,
  type ViewProps,
} from "react-native";
import { Text, textVariants } from "@/components/ui/text";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Animated, {
  Extrapolation,
  FadeIn,
  interpolate,
  useAnimatedStyle,
} from "react-native-reanimated";

const isNewChatView = (s: AssistantState) =>
  s.thread.messages.length === 0 &&
  (!s.thread.isLoading || s.threads.isLoading);

const isHistoryLoadingView = (s: AssistantState) =>
  s.thread.messages.length === 0 &&
  s.thread.isLoading &&
  !s.thread.isDisabled &&
  !s.threads.isLoading;

export type {
  ThreadComponents,
  ThreadGroupPart,
} from "@/components/assistant-ui/elements/thread-components-context";

export type ThreadHistory = {
  /** Whether messages older than the loaded window exist. */
  readonly hasMore: boolean;
  /** Whether a page of older messages is on its way. */
  readonly isLoadingMore: boolean;
  /** Loads the next page of older messages above the window. */
  readonly loadMore: () => void;
};

export type ThreadProps = {
  autoFocus?: boolean | undefined;
  /** Reset bottom-follow when selecting a different conversation. */
  conversationId?: string | null | undefined;
  /** One-shot opening position hint captured when the chat row was tapped. */
  openAnchor?: ChatOpenAnchor | null | undefined;
  /** Remount only the input when entering a new chat, not on every render. */
  focusNewChatKey?: number | undefined;
  /**
   * When false, welcome + composer stay invisible (auth→chat morph). Defaults
   * to true for normal mounts and cold-start restore.
   */
  chromeRevealed?: boolean | undefined;
  /**
   * Override the floating-composer list top inset (defaults to status bar +
   * nav height). Use a small value when the thread sits under solid chrome
   * such as the Samples mode switcher.
   */
  contentPaddingTop?: number | undefined;
  components?: ThreadComponents | undefined;
  /** A windowed thread: the list asks for older messages when it reaches its start and shows the loading edge above them. */
  history?: ThreadHistory | undefined;
  /** Recovery belongs in the transcript, never in a bar that shifts the viewport. */
  notice?: ThreadFooterNotice | null;
  /** Keep access notices next to the editable draft, independent of scroll. */
  composerNotice?: ReactNode;
  /**
   * HITL pause that morphs the composer shell into the response surface:
   * authorization banner, approval buttons, choice options, or free-text.
   */
  waitingAction?: WaitingAction | null;
  /**
   * Free-text ask_question park — normal composer stays visible; prefer Send
   * over Stop once the draft has a reply.
   */
  textReplyPending?: boolean;
  /** Guest hit the free-message limit — don't steal focus into the composer. */
  signupBlocked?: boolean | undefined;
  /**
   * Extra closed-composer inset so the field sits above the empty-home tab
   * bar. Zero on threads and every screen that is not that home tab.
   */
  composerBottomExtra?: number | undefined;
  /** Default placeholder when no project is attached (e.g. "Message agent"). */
  composerPlaceholder?: string | undefined;
};

/** The iOS jump control becomes available before the tail slips under the dock. */
const COMPOSER_CLEARANCE = 24;
const NEAR_BOTTOM_PX = 48;
/** Visual size of the scroll-to-bottom glass control. */
const SCROLL_TO_BOTTOM_SIZE = 34;

type ThreadLiveTurnContextValue = {
  readonly isHydratedUserId: (id: string) => boolean;
  readonly anchoredUserIndex: number | null;
  readonly reportAnchoredRowHeight: (
    role: "user" | "assistant",
    height: number,
  ) => void;
};

const ThreadLiveTurnContext = createContext<ThreadLiveTurnContextValue>({
  isHydratedUserId: () => false,
  anchoredUserIndex: null,
  reportAnchoredRowHeight: () => {},
});

export type ThreadViewportSnapshot = {
  /** The ids of the messages on screen, in list order. */
  readonly visibleMessageIds: readonly string[];
  /**
   * Zero until the list is within one screenful of its end, then the share of
   * that stretch scrolled, so a reading line placed at this fraction of the
   * viewport can still reach the final turns.
   */
  readonly descent: number;
  /** True when the tail is still visible or explicitly being followed. */
  readonly nearBottom: boolean;
  /** The message list's height. */
  readonly height: number;
  /** The message list's offset from the top of the thread viewport, which grows while the history edge shows. */
  readonly top: number;
};

export type ThreadViewport = ThreadViewportSnapshot & {
  /** Scrolls the message list until the message starts at the top of the viewport. */
  readonly scrollToMessage: (id: string) => void;
  /** Scrolls to the latest messages and re-pins follow-while-streaming. */
  readonly scrollToBottom: () => void;
};

type ThreadViewportStore = {
  readonly subscribe: (listener: () => void) => () => void;
  readonly getSnapshot: () => ThreadViewportSnapshot;
  readonly scrollToMessage: (id: string) => void;
  readonly scrollToBottom: () => void;
};

const EMPTY_IDS: readonly string[] = [];
const IDLE_VIEWPORT: ThreadViewportSnapshot = {
  visibleMessageIds: EMPTY_IDS,
  descent: 0,
  nearBottom: true,
  height: 0,
  top: 0,
};
const MESSAGE_VIEWABILITY = {
  minimumViewTime: 0,
  viewAreaCoveragePercentThreshold: 0,
};
type ViewabilityInfo = Parameters<
  NonNullable<FlatListProps<ThreadMessageType>["onViewableItemsChanged"]>
>[0];
const SCROLL_RETRY_DELAY = 100;
const ThreadViewportContext = createContext<ThreadViewportStore>({
  subscribe: () => () => {},
  getSnapshot: () => IDLE_VIEWPORT,
  scrollToMessage: () => {},
  scrollToBottom: () => {},
});

const createViewportStore = () => {
  const listRef = createRef<FlatList<ThreadMessageType>>();
  const listeners = new Set<() => void>();
  let snapshot = IDLE_VIEWPORT;

  return {
    listRef,
    follow: createThreadFollow((options) => listRef.current?.scrollToOffset(options)),
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    getSnapshot: () => snapshot,
    publish: (next: Partial<ThreadViewportSnapshot>) => {
      snapshot = { ...snapshot, ...next };
      for (const listener of listeners) listener();
    },
  };
};

/** What the thread's message list shows right now, for an element that overlays it. */
export const useThreadViewport = (): ThreadViewport => {
  const { subscribe, getSnapshot, scrollToMessage, scrollToBottom } = useContext(
    ThreadViewportContext,
  );
  const snapshot = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  return useMemo(
    () => ({ ...snapshot, scrollToMessage, scrollToBottom }),
    [snapshot, scrollToBottom, scrollToMessage],
  );
};

const copyToClipboard = async (text: string) => {
  await Clipboard.setStringAsync(text);
};

/**
 * Goals and starter prompts prefill a draft. Only the focused screen may consume
 * it: the embedded Home runtime can stay mounted underneath a pushed Job.
 */
const SeedMessageBridge: FC = () => {
  const aui = useAui();
  const focused = useIsFocused();
  const { newChatEntry, activeChatId } = useActiveChat();
  const messageCount = useAuiState((s) => s.thread.messages.length);
  const isRunning = useAuiState((s) => s.thread.isRunning);
  const seed = useSyncExternalStore(
    subscribePendingSeedMessage,
    getPendingSeedMessage,
    getPendingSeedMessage,
  );

  useEffect(() => {
    if (!seed || !focused) return;
    if (activeChatId != null) return;
    if (messageCount > 0 || isRunning) return;

    let cancelled = false;
    const timer = setTimeout(() => {
      if (cancelled || !aui.composer.getState().isEmpty) return;
      const text = takePendingSeedMessage();
      if (!text) return;
      aui.composer.setText(text);
    }, 120);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [seed, focused, newChatEntry, activeChatId, messageCount, isRunning, aui]);

  return null;
};

/**
 * Library "Open chat" sets a pending message id; scroll once the transcript
 * for that chat is mounted.
 */
const QuoteScrollBridge: FC = () => {
  const { activeChatId } = useActiveChat();
  const { scrollToMessage } = useContext(ThreadViewportContext);
  const aui = useAui();
  const attemptedRef = useRef<string | null>(null);

  useEffect(() => {
    if (!activeChatId) return;
    const messageId = takePendingQuoteScroll(activeChatId);
    if (!messageId) return;
    if (attemptedRef.current === messageId) return;
    attemptedRef.current = messageId;

    let attempts = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const tryScroll = () => {
      const index = aui.thread
        .getState()
        .messages.findIndex((message) => message.id === messageId);
      if (index !== -1) {
        scrollToMessage(messageId);
        return;
      }
      attempts += 1;
      if (attempts < 40) {
        timer = setTimeout(tryScroll, 100);
      }
    };

    timer = setTimeout(tryScroll, 50);
    return () => {
      if (timer) clearTimeout(timer);
    };
  }, [activeChatId, aui, scrollToMessage]);

  return null;
};

const ThreadScrollToBottom: FC<{ docked?: boolean; live?: boolean }> = ({
  docked = false,
  live = false,
}) => {
  const { subscribe, getSnapshot, scrollToBottom } = useContext(
    ThreadViewportContext,
  );
  const readNearBottom = () => getSnapshot().nearBottom;
  const nearBottom = useSyncExternalStore(
    subscribe,
    readNearBottom,
    readNearBottom,
  );
  const motion = useMotion();
  const cardColor = usePearlCardBackground();
  const foreground = useCSSVariable("--color-foreground") as string | undefined;
  const scheme = useColorScheme();
  const glassShadow =
    scheme === "dark" ? LIQUID_GLASS_SHADOW_DARK : LIQUID_GLASS_SHADOW_LIGHT;

  if (nearBottom) return null;

  const control = (
    <Animated.View
      entering={motion ? FadeIn.duration(160) : undefined}
      pointerEvents="box-none"
      className={
        docked ? "items-center justify-center" : "absolute inset-x-0 z-10 items-center"
      }
      style={docked ? { height: 48 } : { top: -(SCROLL_TO_BOTTOM_SIZE + 10) }}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Scroll to bottom"
        accessibilityHint={
          live ? "Follows the reply until you scroll away" : undefined
        }
        hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
        onPress={() => {
          scrollToBottom();
          void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(
            () => {},
          );
        }}
        style={[
          glassShadow,
          {
            width: SCROLL_TO_BOTTOM_SIZE,
            height: SCROLL_TO_BOTTOM_SIZE,
            borderRadius: SCROLL_TO_BOTTOM_SIZE / 2,
          },
        ]}
      >
        <LiquidGlassShell
          interactive
          fallbackColor={cardColor}
          style={{
            width: SCROLL_TO_BOTTOM_SIZE,
            height: SCROLL_TO_BOTTOM_SIZE,
            borderRadius: SCROLL_TO_BOTTOM_SIZE / 2,
          }}
          contentStyle={{
            width: SCROLL_TO_BOTTOM_SIZE,
            height: SCROLL_TO_BOTTOM_SIZE,
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <Icon
            as={ArrowDownIcon}
            size={16}
            color={foreground ?? "#0d0d0d"}
          />
        </LiquidGlassShell>
      </Pressable>
    </Animated.View>
  );
  // Transcript scrolls behind the glass jump button and composer.
  return control;
};

export { WaitingActionCard } from "@/components/assistant-ui/elements/waiting-action-card";

export const Thread: FC<ThreadProps> = ({
  autoFocus = true,
  conversationId,
  openAnchor,
  focusNewChatKey = 0,
  chromeRevealed = true,
  contentPaddingTop,
  components = EMPTY_THREAD_COMPONENTS,
  history,
  notice,
  composerNotice,
  waitingAction,
  textReplyPending = false,
  signupBlocked = false,
  composerBottomExtra = 0,
  composerPlaceholder,
}) => {
  const aui = useAui();
  const isRunning = useAuiState((s) => s.thread.isRunning);
  const messageCount = useAuiState((s) => s.thread.messages.length);
  const turnId = useAuiState((s) => {
    const id = s.thread.messages.at(-1)?.metadata.custom?.turnId;
    return typeof id === "string" ? id : null;
  });
  const trailingUserIndex = useAuiState((s) => {
    const list = s.thread.messages;
    const len = list.length;
    if (len === 0) return -1;
    if (list[len - 1]?.role === "user") return len - 1;
    if (
      len >= 2 &&
      list[len - 2]?.role === "user" &&
      list[len - 1]?.role === "assistant"
    ) {
      return len - 2;
    }
    return -1;
  });
  const trailingUserId = useAuiState((s) => {
    const list = s.thread.messages;
    const len = list.length;
    if (len === 0) return null;
    if (list[len - 1]?.role === "user") return list[len - 1]!.id;
    if (
      len >= 2 &&
      list[len - 2]?.role === "user" &&
      list[len - 1]?.role === "assistant"
    ) {
      return list[len - 2]!.id;
    }
    return null;
  });
  // Resolve Reduce Motion before the first assistant text part mounts.
  const motion = useMotion();
  const boot = useBootEntrance();
  const animateScroll = Platform.OS !== "ios" || motion;
  const insets = useSafeAreaInsets();
  const followsKeyboard = Platform.OS === "ios" && !Platform.isPad;
  const floatsComposer = Platform.OS === "ios";
  const dockedJump = floatsComposer;
  const liveFollow = dockedJump && isRunning;
  // Rest under the transparent nav; scroll may fade behind it.
  // 44 ≈ native stack bar height below the status bar inset.
  const topInset =
    contentPaddingTop ?? (floatsComposer ? insets.top + 44 + 16 : 0);
  // Only bottom-docked iPhone keyboards use the spacer; keep other layouts unchanged.
  const viewportRef = useRef<ComponentRef<typeof View>>(null);
  const [viewportTop, setViewportTop] = useState(0);
  const [composerOverlayHeight, setComposerOverlayHeight] = useState(
    insets.bottom + COMPOSER_EDGE + 116,
  );
  const [anchoredUserIndex, setAnchoredUserIndex] = useState<number | null>(
    null,
  );
  const anchoredTurnHeights = useRef({ user: 0, assistant: 0 });
  const runwayRef = useRef(0);
  const [runwayHeight, setRunwayHeight] = useState(0);
  const [store] = useState(createViewportStore);
  const { listRef, follow } = store;
  const metricsRef = useRef({
    contentHeight: 0,
    viewportHeight: 0,
    scrollY: 0,
  });
  const pendingAnchorScrollRef = useRef(false);
  const anchorFrameRef = useRef<number | null>(null);
  const initialOpenPositionedRef = useRef<string | null | undefined>(undefined);
  // Track which message IDs arrived via thread hydration vs. live sends in this
  // session so historical bubbles never replay drop-in animations.
  const hydratedIdsRef = useRef<Set<string>>(new Set());
  const hydratedForConvRef = useRef(conversationId == null);
  const prevConversationIdRef = useRef<string | null | undefined>(
    conversationId,
  );
  const prevMessageCountRef = useRef(messageCount);

  // Detect true conversation switch (ignoring first-send null -> chatId bind
  // while messages are already on screen).
  if (conversationId !== prevConversationIdRef.current) {
    const boundNewChatInPlace =
      prevConversationIdRef.current == null &&
      conversationId != null &&
      messageCount > 0;
    prevConversationIdRef.current = conversationId;
    if (!boundNewChatInPlace) {
      hydratedIdsRef.current = new Set();
      hydratedForConvRef.current = conversationId == null;
      initialOpenPositionedRef.current = undefined;
    }
  }
  if (!hydratedForConvRef.current && messageCount > 0) {
    const looksLikeFreshFirstSend =
      isRunning && prevMessageCountRef.current === 0 && messageCount <= 2;
    if (!looksLikeFreshFirstSend) {
      for (const message of aui.thread.getState().messages) {
        hydratedIdsRef.current.add(message.id);
      }
    }
    hydratedForConvRef.current = true;
  }
  prevMessageCountRef.current = messageCount;

  const isHydratedUserId = useCallback(
    (id: string) => hydratedIdsRef.current.has(id),
    [],
  );

  const bottomInset = (floatsComposer ? composerOverlayHeight : 0) + COMPOSER_CLEARANCE;
  const bottomFrostSolid = floatsComposer
    ? Math.max(
        homeChatFrostSolidCenteredOnComposer(
          insets.bottom,
          composerBottomExtra,
          HOME_TAB_BAR_FADE,
        ),
        composerOverlayHeight - HOME_TAB_BAR_FADE,
      )
    : 0;
  const updateRunway = useCallback(() => {
    const { user, assistant } = anchoredTurnHeights.current;
    const next = anchoredUserIndex === null
      ? 0
      : turnRunwayHeight({
          viewportHeight: Math.ceil(metricsRef.current.viewportHeight),
          topInset,
          bottomInset,
          activeTurnHeight: user + assistant,
        });
    if (next === runwayRef.current) return;
    runwayRef.current = next;
    setRunwayHeight(next);
  }, [anchoredUserIndex, bottomInset, topInset]);

  const reportAnchoredRowHeight = useCallback(
    (role: "user" | "assistant", height: number) => {
      const rounded = Math.ceil(height);
      if (rounded <= 0 || rounded === anchoredTurnHeights.current[role]) return;
      anchoredTurnHeights.current[role] = rounded;
      // Keep measuring for keyboard/rotation changes, but stop rendering the
      // entire thread on every line once the runway is exhausted.
      updateRunway();
    },
    [updateRunway],
  );

  const liveTurn = useMemo<ThreadLiveTurnContextValue>(
    () => ({
      isHydratedUserId,
      anchoredUserIndex,
      reportAnchoredRowHeight,
    }),
    [anchoredUserIndex, isHydratedUserId, reportAnchoredRowHeight],
  );

  const jumpRef = useRef<
    | {
        id: string;
        retried: boolean;
        timer: ReturnType<typeof setTimeout> | undefined;
      }
    | undefined
  >(undefined);
  const { Rail } = components;

  useLayoutEffect(() => () => {
    clearTimeout(jumpRef.current?.timer);
    follow.detach();
    if (anchorFrameRef.current !== null) cancelAnimationFrame(anchorFrameRef.current);
  }, [follow]);
  const lastResetConvRef = useRef<string | null | undefined>(conversationId);
  useLayoutEffect(() => {
    const prev = lastResetConvRef.current;
    lastResetConvRef.current = conversationId;
    const boundNewChatInPlace =
      prev == null && conversationId != null && messageCount > 0;
    if (boundNewChatInPlace) return;
    pendingAnchorScrollRef.current = false;
    initialOpenPositionedRef.current = undefined;
    setAnchoredUserIndex(null);
    anchoredTurnHeights.current = { user: 0, assistant: 0 };
    metricsRef.current = { ...metricsRef.current, contentHeight: 0, scrollY: 0 };
    if (anchorFrameRef.current !== null) cancelAnimationFrame(anchorFrameRef.current);
    anchorFrameRef.current = null;
    store.publish({ nearBottom: true, descent: 1 });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only reset on conversationId switch
  }, [conversationId, store]);

  // ChatGPT-style turn-top anchoring: when a live follow-up turn starts in a
  // multi-turn thread, reserve a dynamic bottom runway and smoothly glide the
  // newly sent user bubble right beneath the top header so the reply streams
  // into calm open space without pushing the user's prompt off-screen.
  useLayoutEffect(() => {
    if (Platform.OS === "web") return;
    if (!isRunning || trailingUserIndex < 0 || !trailingUserId) return;
    if (hydratedIdsRef.current.has(trailingUserId)) return;
    if (!isTurnAnchorEligible(trailingUserIndex)) return;
    if (anchoredUserIndex === trailingUserIndex) return;
    setAnchoredUserIndex(trailingUserIndex);
    anchoredTurnHeights.current = { user: 0, assistant: 0 };
    pendingAnchorScrollRef.current = true;
  }, [anchoredUserIndex, isRunning, trailingUserId, trailingUserIndex]);

  useLayoutEffect(updateRunway, [updateRunway]);

  const jumpTo = useCallback(
    (id: string, animated = animateScroll) => {
      const index = aui.thread
        .getState()
        .messages.findIndex((message) => message.id === id);
      if (index === -1) return;
      listRef.current?.scrollToIndex({
        index,
        animated,
        viewPosition: 0,
      });
    },
    [animateScroll, aui, listRef],
  );

  const scrollToMessage = useCallback(
    (id: string) => {
      follow.detach();
      clearTimeout(jumpRef.current?.timer);
      jumpRef.current = { id, retried: false, timer: undefined };
      jumpTo(id);
    },
    [follow, jumpTo],
  );

  const scrollToBottom = useCallback(() => {
    const { contentHeight, viewportHeight } = metricsRef.current;
    pendingAnchorScrollRef.current = false;
    if (dockedJump) {
      clearTimeout(jumpRef.current?.timer);
      jumpRef.current = undefined;
      follow.jump(metricsRef.current, animateScroll);
    } else {
      listRef.current?.scrollToOffset({
        offset: followEndOffset({ contentHeight, viewportHeight, topInset }),
        animated: animateScroll,
      });
    }
    store.publish({ nearBottom: true, descent: 1 });
  }, [animateScroll, dockedJump, follow, listRef, store, topInset]);

  // The list cannot scroll to a row it has not laid out yet: an instant jump
  // to the estimated offset gets it rendering near the row, and one retry,
  // resolved by id again so a changed list cannot send it to another turn,
  // lands on the row itself.
  const onScrollToIndexFailed = useCallback(
    ({
      index,
      averageItemLength,
    }: {
      index: number;
      averageItemLength: number;
    }) => {
      listRef.current?.scrollToOffset({
        offset: index * averageItemLength,
        animated: false,
      });
      const jump = jumpRef.current;
      if (!jump || jump.retried) return;
      jump.retried = true;
      jump.timer = setTimeout(() => jumpTo(jump.id), SCROLL_RETRY_DELAY);
    },
    [jumpTo, listRef],
  );

  const publishDescent = useCallback(() => {
    if (follow.isFollowing()) return;
    const { contentHeight, viewportHeight, scrollY } = metricsRef.current;
    const remaining = contentHeight - viewportHeight - scrollY;
    const nearBottom =
      viewportHeight <= 0 || contentHeight <= viewportHeight
        ? true
        : remaining <= (dockedJump ? COMPOSER_CLEARANCE : NEAR_BOTTOM_PX);
    const descent =
      viewportHeight > 0
        ? Math.round(
            Math.min(
              1,
              Math.max(0, (viewportHeight - remaining) / viewportHeight),
            ) * 100,
          ) / 100
        : 0;
    const snapshot = store.getSnapshot();
    if (descent !== snapshot.descent || nearBottom !== snapshot.nearBottom) {
      store.publish({ descent, nearBottom });
    }
  }, [dockedJump, follow, store]);

  const runInitialOpenPosition = useCallback(() => {
    if (!conversationId || messageCount <= 0) return;
    if (metricsRef.current.viewportHeight <= 0 || metricsRef.current.contentHeight <= 0) return;
    if (initialOpenPositionedRef.current === conversationId) return;

    const anchor =
      openAnchor && openAnchor.chatId === conversationId
        ? openAnchor
        : { chatId: conversationId, mode: "latest" as const, lastReadAt: null };
    const allMessages = aui.thread.getState().messages;

    if (anchor.mode === "first-unread" && anchor.lastReadAt) {
      const firstUnreadId = firstUnreadMessageId({
        messages: allMessages,
        lastReadAt: anchor.lastReadAt,
        isHidden: isHiddenThreadMessage,
      });
      if (firstUnreadId) {
        follow.detach();
        clearTimeout(jumpRef.current?.timer);
        jumpRef.current = { id: firstUnreadId, retried: false, timer: undefined };
        jumpTo(firstUnreadId, false);
        initialOpenPositionedRef.current = conversationId;
        requestAnimationFrame(() => publishDescent());
        return;
      }
    }

    const { contentHeight, viewportHeight } = metricsRef.current;
    const offset = followEndOffset({ contentHeight, viewportHeight, topInset });
    follow.detach();
    clearTimeout(jumpRef.current?.timer);
    jumpRef.current = undefined;
    metricsRef.current.scrollY = offset;
    listRef.current?.scrollToOffset({ offset, animated: false });
    store.publish({ nearBottom: true, descent: 1 });
    initialOpenPositionedRef.current = conversationId;
  }, [aui, conversationId, follow, jumpTo, listRef, messageCount, openAnchor, publishDescent, store, topInset]);

  useLayoutEffect(() => {
    const wasFollowing = follow.isFollowing();
    follow.setTurn(
      liveFollow ? { conversationId, userId: trailingUserId, turnId } : null,
    );
    // A final size event may have queued a frame just before settlement.
    // Restore the actual arrow visibility even if no more layouts arrive.
    if (wasFollowing && !follow.isFollowing()) publishDescent();
  }, [conversationId, follow, liveFollow, publishDescent, trailingUserId, turnId]);

  const onViewableItemsChanged = useCallback(
    ({ viewableItems }: ViewabilityInfo) => {
      store.publish({
        visibleMessageIds: viewableItems.map((token) => token.item.id),
      });
    },
    [store],
  );

  const onListScroll = useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      const { contentOffset, contentSize, layoutMeasurement } =
        event.nativeEvent;
      // A throttled scroll echo can predate the latest content/keyboard layout.
      if (!dockedJump) {
        metricsRef.current.contentHeight = contentSize.height;
        metricsRef.current.viewportHeight = layoutMeasurement.height;
      }
      metricsRef.current.scrollY = contentOffset.y;
      publishDescent();
    },
    [dockedJump, publishDescent],
  );

  const onListContentSizeChange = useCallback(
    (_width: number, height: number) => {
      metricsRef.current.contentHeight = height;
      follow.resize(metricsRef.current);
      publishDescent();
      // ChatGPT-style turn-top glide: fire one smooth animated scroll when a
      // newly sent follow-up turn and its bottom runway finish laying out,
      // then keep the viewport calm while the assistant streams into the
      // open space (never force-chasing every wrapped line).
      if (
        !pendingAnchorScrollRef.current ||
        metricsRef.current.viewportHeight <= 0 ||
        anchorFrameRef.current !== null
      ) {
        runInitialOpenPosition();
        return;
      }
      anchorFrameRef.current = requestAnimationFrame(() => {
        anchorFrameRef.current = null;
        if (!pendingAnchorScrollRef.current) return;
        pendingAnchorScrollRef.current = false;
        const { contentHeight, viewportHeight } = metricsRef.current;
        listRef.current?.scrollToOffset({
          offset: followEndOffset({ contentHeight, viewportHeight, topInset }),
          animated: animateScroll,
        });
        runInitialOpenPosition();
      });
    },
    [animateScroll, follow, listRef, publishDescent, runInitialOpenPosition, topInset],
  );

  const onManualScrollStart = useCallback(() => {
    follow.detach();
    pendingAnchorScrollRef.current = false;
    if (anchorFrameRef.current !== null) cancelAnimationFrame(anchorFrameRef.current);
    anchorFrameRef.current = null;
  }, [follow]);
  const onManualScrollEnd = useCallback(() => {
    publishDescent();
  }, [publishDescent]);

  const onListLayout = useCallback(
    (event: LayoutChangeEvent) => {
      const { height, y } = event.nativeEvent.layout;
      metricsRef.current.viewportHeight = height;
      follow.resize(metricsRef.current);
      updateRunway();
      const snapshot = store.getSnapshot();
      if (height !== snapshot.height || y !== snapshot.top) {
        store.publish({ height, top: y });
      }
      publishDescent();
      runInitialOpenPosition();
    },
    [follow, publishDescent, runInitialOpenPosition, store, updateRunway],
  );

  useLayoutEffect(() => {
    runInitialOpenPosition();
  }, [runInitialOpenPosition]);

  const viewport = useMemo(
    () => ({
      subscribe: store.subscribe,
      getSnapshot: store.getSnapshot,
      scrollToMessage,
      scrollToBottom,
    }),
    [store, scrollToBottom, scrollToMessage],
  );

  useEffect(() => {
    if (isRunning) {
      AccessibilityInfo.announceForAccessibility("Assistant is working");
    }
  }, [isRunning]);

  const measureViewport = () => {
    viewportRef.current?.measureInWindow((_x, y) => setViewportTop(y));
  };
  // Reserve the actual overlay height at the end of the list, not in its viewport.
  const measureComposerOverlay = (event: LayoutChangeEvent) => {
    const height = Math.ceil(event.nativeEvent.layout.height);
    setComposerOverlayHeight((current) =>
      current === height ? current : height,
    );
  };
  // Status sits in the composer dock. A list footer lands under the floating
  // composer, which is the blank gap above Ask Pearl.
  const statusNotice = notice?.kind === "status" ? notice : null;
  const listNotice = notice && notice.kind !== "status" ? notice : null;

  const threadViewport = (
    <View
      ref={followsKeyboard ? undefined : viewportRef}
      onLayout={followsKeyboard ? undefined : measureViewport}
      className="aui-thread-viewport relative mx-auto w-full max-w-[44rem] flex-1"
    >
      <AuiIf condition={(s) => isNewChatView(s) && !notice}>
        <View style={{ flex: 1, opacity: chromeRevealed ? 1 : 0 }}>
          {followsKeyboard ? (
            <IosWelcome />
          ) : (
            <AndroidWelcome />
          )}
        </View>
      </AuiIf>
      <AuiIf condition={isHistoryLoadingView}>
        <View className="flex-1">
          <ThreadHistorySkeleton />
        </View>
      </AuiIf>
      <AuiIf condition={(s) => s.thread.messages.length > 0 || !!notice}>
        <View className="relative flex-1">
          {history?.isLoadingMore ? <HistoryEdge overlay /> : null}
          <ThreadPrimitive.MessagesFlatList
            // Viewability props cannot change once a FlatList is mounted.
            key={Rail ? "tracked" : "plain"}
            ref={listRef}
            autoScroll={false}
            scrollToBottomOnRunStart={false}
            {...(Platform.OS !== "web" ? {
              onScrollBeginDrag: onManualScrollStart,
              onScrollEndDrag: onManualScrollEnd,
              onMomentumScrollEnd: onManualScrollEnd,
            } : {})}
            className="aui-message-group flex-1"
            contentContainerClassName={cn(
              // 12px between turns; assistant internals use gap-2 (8px).
              "gap-3 px-4",
              !floatsComposer && "pt-4 pb-6",
              Rail && "pl-10",
            )}
            contentContainerStyle={
              floatsComposer
                ? {
                    paddingTop: topInset,
                    // Resting messages clear the floating composer, but can scroll behind it.
                    paddingBottom: bottomInset,
                  }
                : undefined
            }
            showsVerticalScrollIndicator={false}
            keyboardDismissMode="interactive"
            keyboardShouldPersistTaps="handled"
            ListFooterComponent={
              listNotice || runwayHeight > 0 ? (
                <>
                  {listNotice ? <ThreadNotice {...listNotice} /> : null}
                  {runwayHeight > 0 ? (
                    <View
                      pointerEvents="none"
                      style={{ height: runwayHeight }}
                    />
                  ) : null}
                </>
              ) : undefined
            }
            onContentSizeChange={onListContentSizeChange}
            onLayout={onListLayout}
            onScroll={onListScroll}
            scrollEventThrottle={16}
            {...(Rail ? {
              onScrollToIndexFailed,
              onViewableItemsChanged,
              viewabilityConfig: MESSAGE_VIEWABILITY,
            } : {})}
            // MessagesFlatList owns both onStartReached and native visible-row anchoring.
            {...(history ? { history, onStartReachedThreshold: 0.15 } : {})}
          >
            {renderThreadMessage}
          </ThreadPrimitive.MessagesFlatList>
        </View>
      </AuiIf>
      {floatsComposer ? (
        <ThreadEdgeFades topHeight={48} bottomSolidHeight={bottomFrostSolid} />
      ) : null}
      {/*
        Never opacity-hide this subtree. GlassView / liquid glass ancestors that
        hit ~0 alpha skip the UIKit effect forever (expo-glass-effect docs).
        During auth handoff, keep the dock unmounted instead of alpha=0.
      */}
      {chromeRevealed ? (
        <Animated.View
          // Cold-launch entrance: rise only, never opacity — this
          // subtree holds the composer's GlassView (see note above).
          entering={
            boot && motion && messageCount === 0
              ? bootRiseEnter(
                  BOOT_BOTTOM_CHROME_DELAY_MS,
                  BOOT_CHROME_RISE_PX,
                )
              : undefined
          }
          pointerEvents={floatsComposer ? "box-none" : undefined}
          className={floatsComposer ? "absolute inset-x-0 bottom-0" : undefined}
          style={{ overflow: "visible" }}
        >
          {/* Keep the jump row out of the measurement so toggling it never
              changes the scroll range, runway, or composer position. */}
          {dockedJump && <ThreadScrollToBottom docked live={liveFollow} />}
          <View
            pointerEvents="box-none"
            onLayout={floatsComposer ? measureComposerOverlay : undefined}
          >
            {statusNotice ? <ThreadNotice {...statusNotice} /> : null}
            {composerNotice ??
              (statusNotice ? null : <ThreadFollowupSuggestions />)}
            <View className="relative" pointerEvents="box-none">
              {!dockedJump && <ThreadScrollToBottom />}
              <WalkthroughHost id="composer">
                <ComposerDock
                  floats={floatsComposer}
                  waitingAction={waitingAction}
                  textReplyPending={textReplyPending}
                  autoFocus={autoFocus && !signupBlocked}
                  focusNewChatKey={focusNewChatKey}
                  conversationId={conversationId}
                  bottomExtra={composerBottomExtra}
                  composerPlaceholder={composerPlaceholder}
                />
              </WalkthroughHost>
            </View>
          </View>
        </Animated.View>
      ) : null}
      {Rail && (
        <View
          pointerEvents="box-none"
          className="aui-thread-rail absolute inset-0"
        >
          <Rail />
        </View>
      )}
    </View>
  );

  return (
    <ThreadComponentsContext.Provider value={components}>
      <ComposerOwnsHitlContext.Provider value={waitingAction != null}>
        <ThreadLiveTurnContext.Provider value={liveTurn}>
          <ThreadViewportContext.Provider value={viewport}>
            <SelectionBookmarkBridge />
            <SeedMessageBridge />
            <QuoteScrollBridge />
            <ThreadPrimitive.Root className="aui-root aui-thread-root bg-background flex-1">
              {followsKeyboard ? (
                <IosKeyboardLayout seedAtZero={conversationId == null}>
                  {threadViewport}
                </IosKeyboardLayout>
              ) : (
                <KeyboardAvoidingView
                  className="flex-1"
                  behavior={Platform.OS === "ios" ? "padding" : undefined}
                  keyboardVerticalOffset={viewportTop - insets.bottom}
                >
                  {threadViewport}
                </KeyboardAvoidingView>
              )}
            </ThreadPrimitive.Root>
          </ThreadViewportContext.Provider>
        </ThreadLiveTurnContext.Provider>
      </ComposerOwnsHitlContext.Provider>
    </ThreadComponentsContext.Provider>
  );
};

const DefaultWelcome: FC = () => null;

const AndroidWelcome: FC = () => {
  // Vertical scroll lives inside each home overview page so the horizontal
  // pager can own swipe gestures without fighting an outer ScrollView.
  return (
    <View style={{ flex: 1 }}>
      <WelcomeSlot />
    </View>
  );
};

const IosWelcome: FC = () => {
  const keyboardHeight = useContext(KeyboardHeightContext)!;
  const chrome = useComposerChrome();
  const keyboardOpen = useKeyboardCovered(keyboardHeight);

  const fadeStyle = useAnimatedStyle(() => ({
    // Undo only the spacer's shrink for the welcome. Its centered greeting
    // and bottom-aligned starters stay put through the fade in either direction.
    bottom: -keyboardHeight.value,
    opacity: interpolate(keyboardHeight.value, [0, 100], [1, 0], Extrapolation.CLAMP),
  }));
  const dismissComposer = useCallback(() => {
    if (!KeyboardController.isVisible()) return;
    chrome?.collapseNow();
    void KeyboardController.dismiss();
  }, [chrome]);
  // Flex shell: welcome content is interactive & scrollable while the keyboard
  // is closed; once the keyboard rises, it fades out and yields touches to the
  // backdrop so tapping dismisses the composer.
  return (
    <View style={{ flex: 1 }}>
      <Animated.View
        pointerEvents={keyboardOpen ? "none" : "box-none"}
        accessibilityElementsHidden={keyboardOpen}
        importantForAccessibility={keyboardOpen ? "no-hide-descendants" : "auto"}
        style={[StyleSheet.absoluteFill, fadeStyle]}
      >
        <WelcomeSlot />
      </Animated.View>
      {keyboardOpen ? (
        <Animated.ScrollView
          style={StyleSheet.absoluteFill}
          contentContainerStyle={{ flexGrow: 1 }}
          keyboardDismissMode="interactive"
          keyboardShouldPersistTaps="handled"
          alwaysBounceVertical
          showsVerticalScrollIndicator={false}
          accessibilityElementsHidden
        >
          <Pressable
            accessible={false}
            onPress={dismissComposer}
            style={{ flex: 1 }}
          />
        </Animated.ScrollView>
      ) : null}
    </View>
  );
};

const WelcomeSlot: FC = () => {
  const { Welcome } = useContext(ThreadComponentsContext);
  const Component = Welcome ?? DefaultWelcome;
  return <Component />;
};

function isHiddenThreadMessage(message: {
  readonly role: string;
  readonly parts?: readonly { readonly type: string; readonly text?: string }[];
  readonly content?: readonly { readonly type: string; readonly text?: string }[];
}): boolean {
  if (message.role !== "user") return false;
  const parts = message.parts ?? message.content ?? [];
  return parts.some(
    (part) =>
      part.type === "text" && isTaskNotification(part.text ?? ""),
  );
}

const MessageDayRule: FC = () => {
  const label = useAuiState((s) => {
    if (isHiddenThreadMessage(s.message)) return null;
    const current = s.message.createdAt;
    let previous: Date | undefined;
    for (let i = s.message.index - 1; i >= 0; i -= 1) {
      const earlier = s.thread.messages[i];
      if (!earlier || isHiddenThreadMessage(earlier)) continue;
      previous = earlier.createdAt;
      break;
    }
    if (!shouldShowDaySeparator(current, previous)) return null;
    // Day rule carries the clock — user bubbles stay clean.
    return `${formatMessageDay(current)} · ${formatMessageTime(current)}`;
  });
  if (!label) return null;
  return (
    <View
      accessibilityRole="header"
      className="aui-message-day-rule my-1 items-center py-1"
    >
      <Text variant="caption" tone="muted">
        {label}
      </Text>
    </View>
  );
};

const renderThreadMessage = () => <ThreadMessage />;

const ThreadMessage: FC = () => {
  const role = useAuiState((s) => s.message.role);
  const index = useAuiState((s) => s.message.index);
  const isEditing = useAuiState((s) => s.message.composer.isEditing);
  const isSpoken = useAuiState((s) => s.message.metadata.modality === "voice");
  const { anchoredUserIndex, reportAnchoredRowHeight } = useContext(
    ThreadLiveTurnContext,
  );
  const { AssistantMessage: CustomAssistantMessage } = useContext(
    ThreadComponentsContext,
  );
  const Assistant = CustomAssistantMessage ?? AssistantMessage;

  let body: ReactNode;
  if (isEditing) body = <EditComposer />;
  else if (isSpoken) body = <SpokenMessage />;
  else if (role === "user") body = <UserMessage />;
  else body = <Assistant />;

  const anchoredRole =
    anchoredUserIndex === null
      ? null
      : index === anchoredUserIndex
        ? ("user" as const)
        : index === anchoredUserIndex + 1
          ? ("assistant" as const)
          : null;

  const content = (
    <>
      <MessageDayRule />
      {body}
    </>
  );

  if (!anchoredRole) {
    return content;
  }

  return (
    <View
      onLayout={(event) => {
        reportAnchoredRowHeight(anchoredRole, event.nativeEvent.layout.height);
      }}
    >
      {content}
    </View>
  );
};

type VoiceRunPosition = "single" | "start" | "middle" | "end";

const useVoiceRunPosition = (): VoiceRunPosition =>
  useAuiState((s) => {
    const before =
      s.thread.messages[s.message.index - 1]?.metadata.modality === "voice";
    const after =
      s.thread.messages[s.message.index + 1]?.metadata.modality === "voice";
    if (before) return after ? "middle" : "end";
    return after ? "start" : "single";
  });

const SpokenText: TextMessagePartComponent = ({ text }) => (
  <Text
    variant="secondary"
    className="aui-spoken-message-text leading-relaxed"
    selectable
    selectionColor="rgba(127, 127, 127, 0.35)"
  >
    {text}
  </Text>
);

const SpokenMessage: FC = () => {
  const role = useAuiState((s) => s.message.role);
  const position = useVoiceRunPosition();
  const isSpeaking = useAuiState(
    (s) =>
      s.message.role === "assistant" && s.message.status?.type === "running",
  );
  const opensExchange = position === "start" || position === "single";

  return (
    <MessagePrimitive.Root
      className={cn(
        "aui-spoken-message bg-muted/40 mx-2 px-3 py-1.5",
        `aui-spoken-message-${position}`,
        position === "single" && "rounded-xl py-2",
        position === "start" && "rounded-t-xl pt-2",
        position === "middle" && "-mt-6",
        position === "end" && "-mt-6 rounded-b-xl pb-2",
      )}
    >
      {opensExchange && (
        <View className="aui-spoken-exchange-header mb-1.5 flex-row items-center gap-1.5">
          <Icon as={PhoneIcon} className="text-muted-foreground size-3" />
          <Text variant="caption">Voice conversation</Text>
        </View>
      )}
      <View className="aui-spoken-message-content flex-row items-start gap-2">
        <View
          className="mt-1 shrink-0"
          accessible
          accessibilityLabel={role === "user" ? "You said" : "Assistant said"}
        >
          <Icon
            as={role === "user" ? MicIcon : AudioLinesIcon}
            className="text-muted-foreground size-3.5"
          />
        </View>
        <View className="min-w-0 flex-1 flex-row items-center gap-2">
          <View className="min-w-0 flex-1">
            <MessagePrimitive.Parts components={{ Text: SpokenText }} />
            {isSpeaking && (
              <TypingIndicator
                variant="bare"
                announce={false}
                className="aui-spoken-message-indicator ms-1"
                accessibilityLabel="Assistant is speaking"
              />
            )}
          </View>
          <SpokenActionBar />
        </View>
      </View>
    </MessagePrimitive.Root>
  );
};

const SpokenActionBar: FC = () => (
  <AuiIf
    condition={(s) =>
      !(s.message.role === "assistant" && s.message.status?.type === "running")
    }
  >
    <View className="aui-spoken-action-bar flex-row gap-1">
      <ActionBarPrimitive.Copy
        copyToClipboard={copyToClipboard}
        className={iconButtonClassName}
        hitSlop={groupedIconButtonHitSlop}
        accessibilityLabel="Copy"
      >
        {({ isCopied }) => (
          <Icon
            as={isCopied ? CheckIcon : CopyIcon}
            className="text-muted-foreground size-3.5"
          />
        )}
      </ActionBarPrimitive.Copy>
    </View>
  </AuiIf>
);

// The edge sits above the list rather than inside it as a header: the list
// keeps its first visible row anchored, so a header inserted above that row
// would land outside the viewport instead of pushing into it.
const HistoryEdge: FC<{ overlay?: boolean }> = ({ overlay = false }) => {
  useAnnounce("Loading earlier messages");

  return (
    <View
      pointerEvents="none"
      className={cn(
        "aui-thread-history-edge items-center",
        overlay
          ? "absolute inset-x-0 top-0 z-10 pb-2 pt-1"
          : "pb-4",
      )}
      accessibilityLiveRegion={webLiveRegion}
    >
      <ShimmerLabel variant="secondary" tone="muted">
        Loading earlier messages
      </ShimmerLabel>
    </View>
  );
};

const ThreadHistorySkeleton: FC = () => (
  <View
    className="aui-thread-history-skeleton gap-6 px-4 pt-4"
    accessible
    accessibilityRole="progressbar"
    accessibilityLabel="Loading conversation"
  >
    <View className="bg-muted ml-auto h-9 w-2/5 rounded-xl" />
    <View className="gap-2">
      <View className="bg-muted h-4 w-11/12 rounded" />
      <View className="bg-muted h-4 w-4/5 rounded" />
      <View className="bg-muted h-4 w-3/5 rounded" />
    </View>
    <View className="bg-muted ml-auto h-9 w-1/3 rounded-xl" />
    <View className="gap-2">
      <View className="bg-muted h-4 w-10/12 rounded" />
      <View className="bg-muted h-4 w-2/3 rounded" />
    </View>
  </View>
);

// Connection / send failures are explained via ThreadNotice + Resend — never
// as assistant chat copy (ErrorPrimitive / failure banners).

/**
 * Detect structured markdown so plain user lines can hug Text width instead
 * of expanding through the iOS TextInput Marked path.
 */
function userTextHasMarkdown(text: string): boolean {
  const hasTableSyntax =
    /^\s*\|.+\|\s*$/m.test(text) &&
    /^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)+\|?\s*$/m.test(text);
  return (
    /```/.test(text) ||
    /`[^`\n]+`/.test(text) ||
    /\*\*[^*\n]+\*\*/.test(text) ||
    /__[^_\n]+__/.test(text) ||
    /\[[^\]]+\]\([^)\s]+\)/.test(text) ||
    /!\[[^\]]*\]\([^)\s]+\)/.test(text) ||
    /^#{1,6}\s/m.test(text) ||
    /^>\s/m.test(text) ||
    /^[-*+]\s+\S/m.test(text) ||
    /^\d+\.\s+\S/m.test(text) ||
    hasTableSyntax
  );
}

/**
 * Plain user copy uses label Text so the bubble shrinks to the longest line
 * (capped by the shell's max-w). Project directives render as chips. Markdown
 * keeps the shared Marked renderer (after stripping directives to labels).
 */
const UserText: TextMessagePartComponent = ({ text, status }) => {
  const segments = parseDirectiveSegments(text);
  const hasProjectChip = segments.some(
    (segment) => segment.kind === "mention" && segment.type === "project",
  );
  const visible = plainTextFromDirectives(text);
  const copyVisible = () => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    void copyToClipboard(visible);
  };

  if (hasProjectChip) {
    return (
      <View
        className="aui-user-message-text flex-row flex-wrap items-center gap-1"
        onStartShouldSetResponder={() => false}
      >
        {segments.map((segment, index) => {
          if (segment.kind === "text") {
            if (!segment.text) return null;
            return (
              <Text
                key={`t-${index}`}
                variant="label"
                className="text-foreground"
                onLongPress={copyVisible}
              >
                {segment.text}
              </Text>
            );
          }
          if (segment.type !== "project") {
            return (
              <Text
                key={`m-${index}`}
                variant="label"
                className="text-foreground"
                onLongPress={copyVisible}
              >
                {segment.label}
              </Text>
            );
          }
          return (
            <ProjectMentionChip
              key={`p-${segment.id}-${index}`}
              name={segment.label}
              compact
            />
          );
        })}
      </View>
    );
  }

  if (userTextHasMarkdown(text)) {
    return (
      <View className="aui-user-message-text">
        <MarkdownText
          type="text"
          text={text}
          status={status ?? { type: "complete" }}
        />
      </View>
    );
  }
  return (
    <Text
      variant="label"
      className="aui-user-message-text"
      onLongPress={copyVisible}
    >
      {text}
    </Text>
  );
};

const ReasoningHidden = () => null;

// PartByIndex mounts the fallback as a React component. Closing over a new
// block array here would replace the whole tool subtree on every text delta.
const ContentIndex = createContext(0);
const InlineToolFallback: ToolCallMessagePartComponent = (props) => {
  const index = useContext(ContentIndex);
  const {
    ToolFallback: ToolFallbackComponent = ToolFallback,
    TaskGroup: TaskGroupComponent = TaskGroup,
  } = useContext(ThreadComponentsContext);
  if (
    props.toolName === "todo" ||
    (isTimelineToolCall(props) && !isDrivePreviewTool(props.toolName))
  ) {
    return null;
  }
  if (!DELEGATION_TOOLS.has(props.toolName)) {
    return <ToolFallbackComponent {...props} />;
  }
  const status = props.status ?? { type: "complete" as const };
  const group: ThreadGroupPart = {
    type: "group-task",
    indices: [index],
    status,
    counts: {
      running: status.type === "running" ? 1 : 0,
      complete: status.type === "complete" ? 1 : 0,
      incomplete: status.type === "incomplete" ? 1 : 0,
      requiresAction: status.type === "requires-action" ? 1 : 0,
    },
  };
  return <TaskGroupComponent group={group} />;
};

const contentPartComponents = {
  Text: AssistantInlineText,
  Image,
  File,
  Reasoning: ReasoningHidden,
  tools: { Fallback: InlineToolFallback },
};

export const AssistantMessage: FC = () => {
  const messageId = useAuiState((s) => s.message.id);
  const messageParts = useAuiState(
    (s) => s.message.parts,
  ) as readonly (AssistantMessagePart & { readonly toolCallId?: string })[];
  const blocks = useMemo(
    () => splitAssistantBlocks(messageParts),
    [messageParts],
  );
  const lastTimeline = lastTimelineBlockIndex(blocks);
  const statusType = useAuiState((s) => s.message.status?.type);
  // Keep timeline live until the answer has painted a finished word — otherwise
  // chrome dies as soon as a text part mounts and the body is still blank.
  const answerHasPaintedWord = messageParts.some(
    (part) =>
      part.type === "text" &&
      typeof part.text === "string" &&
      (/\S+\s/.test(part.text) ||
        (statusType !== "running" && part.text.trim().length > 0)),
  );
  return (
    <MessagePrimitive.Root className="aui-assistant-message-root gap-2">
      <QuoteSelectionProvider>
        <MessageFileToolClaims />
        {/* 8px stack: timeline meta → answer; sources join the footer with actions. */}
        <View className="aui-assistant-message-content gap-2">
          {/* Todos sit above interleaved content so the checklist stays
              visible while the agent works (parity with web placement). */}
          <SessionTodoList />
          {blocks.flatMap((block, blockIndex) => {
            if (block.kind === "timeline") {
              return (
                <SessionTimelineSegment
                  key={`timeline-${block.indices[0] ?? blockIndex}`}
                  indices={block.indices}
                  isLast={blockIndex === lastTimeline}
                  live={
                    blockIndex === lastTimeline &&
                    (lastTimeline === blocks.length - 1 || !answerHasPaintedWord)
                  }
                />
              );
            }
            // Keep calls at the same React depth when a preceding tool
            // moves between an approval card and the collapsed timeline.
            return block.indices.map((index) => (
              <ContentIndex.Provider
                key={`${messageId}:${messageParts[index]?.toolCallId || `part-${index}`}`}
                value={index}
              >
                <MessagePrimitive.PartByIndex
                  index={index}
                  components={contentPartComponents}
                />
              </ContentIndex.Provider>
            ));
          })}
          <AssistantThinking />
          <ConnectionCards />
        </View>
        <AssistantMessageFooter />
      </QuoteSelectionProvider>
    </MessagePrimitive.Root>
  );
};

const AssistantMessageFooter: FC = () => {
  const motion = useMotion();
  const settled = useAuiState((s) =>
    isAssistantFooterVisible({
      role: s.message.role,
      statusType: s.message.status?.type,
      custom: s.message.metadata?.custom as Record<string, unknown> | undefined,
    }),
  );
  // Only enter-animate Sources/copy/timestamp after an in-session settle — not
  // when opening a previous thread that already finished.
  const sawRunningRef = useRef(false);
  if (!settled) sawRunningRef.current = true;
  const enterFromLiveSettle = sawRunningRef.current && settled;
  // Defer sources, branch picker, and copy/quote until the assistant message
  // finishes loading/streaming.
  if (!settled) return null;
  return (
    <Animated.View
      entering={motion && enterFromLiveSettle ? actionBarEnter : undefined}
      className="aui-assistant-message-footer gap-2"
    >
      <MessageSources />
      <View className="flex-row items-center gap-2">
        <BranchPicker />
        <AssistantActionBar />
      </View>
    </Animated.View>
  );
};

// Compact action glyphs (~16px) in a 28px visual button; hitSlop keeps ~44pt.
const assistantActionButtonClassName =
  "aui-assistant-action-button active:bg-muted size-7 items-center justify-center rounded-md";
const assistantActionHitSlop = { top: 8, bottom: 8, left: 8, right: 8 };

const AssistantActionBar: FC = () => {
  const markdown = useAuiState((s) =>
    copyableTextFromMessageText(
      s.message.parts
        .filter((part) => part.type === "text")
        .map((part) => part.text)
        .join("\n\n"),
    ),
  );
  return (
    <View className="aui-assistant-action-bar-root flex-row gap-1">
      <ActionBarPrimitive.Copy
        copyToClipboard={copyToClipboard}
        className={assistantActionButtonClassName}
        hitSlop={assistantActionHitSlop}
        accessibilityLabel="Copy"
      >
        {({ isCopied }) => (
          <Icon
            as={isCopied ? CheckIcon : CopyIcon}
            className="text-muted-foreground size-4"
          />
        )}
      </ActionBarPrimitive.Copy>
      <SaveQuoteAction markdown={markdown} />
    </View>
  );
};

const UserMessage: FC = () => {
  const motion = useMotion();
  const messageId = useAuiState((s) => s.message.id);
  const index = useAuiState((s) => s.message.index);
  const branchCount = useAuiState((s) => s.message.branchCount);
  const threadRunning = useAuiState((s) => s.thread.isRunning);
  const messageCount = useAuiState((s) => s.thread.messages.length);
  const lastRole = useAuiState(
    (s) => s.thread.messages[s.thread.messages.length - 1]?.role,
  );
  const { isHydratedUserId } = useContext(ThreadLiveTurnContext);
  const internalMessage = useAuiState((s) =>
    s.message.role === "user" && s.message.parts.some((part) =>
      part.type === "text" && isTaskNotification(part.text ?? ""),
    ),
  );
  if (internalMessage) return null;
  // Enter only for a just-sent trailing user bubble during a live turn —
  // including when the pending assistant row mounted in the same batch — and
  // never when hydrating an existing thread.
  const enterFromLiveSend =
    motion &&
    Platform.OS !== "web" &&
    !isHydratedUserId(messageId) &&
    isLiveTrailingUserMessage({
      role: "user",
      index,
      messageCount,
      threadRunning,
      lastRole,
    });
  return (
    <UserMessageDropIn animate={enterFromLiveSend}>
      <MessagePrimitive.Root
        className={cn(
          "aui-user-message-root items-end",
          branchCount > 1 && "gap-y-1.5",
        )}
      >
        <UserMessageAttachments />
        <View className="aui-user-message-content bg-muted max-w-[85%] min-w-0 shrink rounded-2xl px-4 py-2">
          <MessagePrimitive.Parts
            components={{ Text: UserText, Image, File }}
          />
        </View>
        {branchCount > 1 ? (
          <View className="aui-user-message-footer flex-row items-center justify-end gap-2">
            <BranchPicker />
          </View>
        ) : null}
      </MessagePrimitive.Root>
    </UserMessageDropIn>
  );
};

const ThreadNotice: FC<NonNullable<ThreadProps["notice"]>> = (notice) => {
  if (notice.kind === "connection") {
    return (
      <ConnectionState
        phase={notice.phase}
        attempt={notice.attempt}
        message={notice.message}
        onRetry={notice.onRetry}
        onResumedClear={notice.onResumedClear}
      />
    );
  }
  if (notice.kind === "error") {
    return (
      <ErrorState
        title={notice.title}
        detail={notice.detail}
        retrying={Boolean(notice.retrying)}
        actionLabel={notice.actionLabel}
        onRetry={notice.onRetry}
      />
    );
  }
  return (
    <View className="border-border/60 bg-muted/40 mx-4 my-3 rounded-xl border p-3">
      <Text variant="secondary" accessibilityRole="alert">
        {notice.text}
      </Text>
    </View>
  );
};

const DefaultEditComposerInput: FC = () => (
  <ComposerPrimitive.Input
    className={cn(
      "aui-edit-composer-input web:resize-none web:outline-none min-h-14 px-4 pt-3 pb-1",
      textVariants({ variant: "body" }),
    )}
    multiline
    autoFocus
  />
);

const EditComposer: FC = () => {
  const { ComposerInput = DefaultEditComposerInput } = useContext(
    ThreadComponentsContext,
  );

  return (
    <MessagePrimitive.Root className="aui-edit-composer-wrapper px-2">
      <ComposerPrimitive.Root className="aui-edit-composer-root border-border/60 dark:border-muted-foreground/15 bg-card ms-auto w-full max-w-[85%] rounded-3xl border">
        <ComposerInput />
        <View className="aui-edit-composer-footer mx-2.5 mb-2.5 flex-row items-center gap-1.5 self-end">
          <ComposerPrimitive.Cancel className="active:bg-accent h-8 justify-center rounded-full px-3.5">
            <Text variant="secondary" weight="medium">
              Cancel
            </Text>
          </ComposerPrimitive.Cancel>
          <ComposerPrimitive.Send className="bg-primary active:bg-primary/90 h-8 justify-center rounded-full px-3.5">
            <Text
              variant="secondary"
              weight="medium"
              className="text-primary-foreground"
            >
              Update
            </Text>
          </ComposerPrimitive.Send>
        </View>
      </ComposerPrimitive.Root>
    </MessagePrimitive.Root>
  );
};

const BranchPicker: FC<ViewProps> = ({ className, ...rest }) => {
  const branchCount = useAuiState((s) => s.message.branchCount);
  if (branchCount <= 1) return null;

  return (
    <View
      className={cn(
        "aui-branch-picker-root -ms-2 me-2 flex-row items-center",
        className,
      )}
      {...rest}
    >
      <BranchPickerPrimitive.Previous
        className={cn(iconButtonClassName, "disabled:opacity-35")}
        hitSlop={groupedIconButtonHitSlop}
        accessibilityLabel="Previous"
      >
        <Icon as={ChevronLeftIcon} className="text-muted-foreground size-4" />
      </BranchPickerPrimitive.Previous>
      <Text
        variant="caption"
        weight="medium"
        className="aui-branch-picker-state"
      >
        <BranchPickerPrimitive.Number /> / <BranchPickerPrimitive.Count />
      </Text>
      <BranchPickerPrimitive.Next
        className={cn(iconButtonClassName, "disabled:opacity-35")}
        hitSlop={groupedIconButtonHitSlop}
        accessibilityLabel="Next"
      >
        <Icon as={ChevronRightIcon} className="text-muted-foreground size-4" />
      </BranchPickerPrimitive.Next>
    </View>
  );
};
