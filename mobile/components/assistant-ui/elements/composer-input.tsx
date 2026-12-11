import { useComposerChrome } from "@/components/assistant-ui/elements/composer-chrome";
import {
  COMPOSER_CHIP,
  COMPOSER_COLLAPSED_INPUT_PAD_Y,
  COMPOSER_EXPANDED_INPUT_MAX,
  COMPOSER_EXPANDED_INPUT_MIN,
  COMPOSER_MINIMIZED_EDGE,
  COMPOSER_MORPH_RANGE,
  COMPOSER_ROW_GAP,
  COMPOSER_SHELL_PAD_X,
  COMPOSER_SIZE_TIMING,
  composerChromeProgress,
  composerPlaceholderOpacity,
  composerWidthProgress,
  estimateComposerInputHeight,
} from "@/components/assistant-ui/elements/composer-morph";
import { ProjectMentionChip } from "@/components/assistant-ui/elements/composer-project-mention";
import {
  KeyboardHeightContext,
  KeyboardSpanContext,
} from "@/components/assistant-ui/elements/ios-keyboard-layout.aui";
import { useHydrated } from "@/components/assistant-ui/elements/surfaces";
import { TEXT_METRICS, Text, textVariants } from "@/components/ui/text";
import { cn } from "@/lib/utils";
import { useActiveChat } from "@/src/chat-context";
import { registerComposerInputFocus } from "@/src/composer-input-focus";
import { KeyboardController } from "@/src/keyboard-controller";
import { DOMAIN_LIST_STALE_MS, queryKeys } from "@/src/query-client";
import { fetchProjects, type ProjectDto } from "@/src/projects-client";
import { useAui, useAuiState } from "@assistant-ui/react-native";
import { useQuery } from "@tanstack/react-query";
import * as Haptics from "expo-haptics";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FC,
} from "react";
import {
  Platform,
  TextInput,
  useColorScheme,
  useWindowDimensions,
  View,
  type TextInputInstance,
  type TextInputKeyPressEvent,
} from "react-native";
import Animated, {
  interpolate,
  runOnJS,
  useAnimatedReaction,
  useAnimatedStyle,
  withTiming,
  type SharedValue,
} from "react-native-reanimated";
import { builtinSpecialistBySlug } from "../../../../lib/builtin-specialists/catalog";
import {
  deleteChipBeforeCaret,
  draftPartsFromText,
  insertProjectMention,
  serializeDraftParts,
  trailingMentionQuery,
  type ComposerDraftPart,
} from "../../../../lib/chat/project-mentions";

const AnimatedTextInput = Animated.createAnimatedComponent(TextInput);

export const ComposerInputHeightContext =
  createContext<SharedValue<number> | null>(null);

export type MentionMenuState = {
  readonly open: boolean;
  readonly query: string;
};

export type ComposerMentionApi = {
  readonly setMenu: (next: MentionMenuState) => void;
  readonly selectProject: (project: ProjectDto) => void;
  readonly registerSelectHandler: (
    handler: ((project: ProjectDto) => void) | null,
  ) => void;
};

export const ComposerMentionContext = createContext<ComposerMentionApi | null>(
  null,
);

export function useComposerMention(): ComposerMentionApi | null {
  return useContext(ComposerMentionContext);
}

export const COMPOSER_PLACEHOLDER_NAME_MAX = 28;

export function composerPlaceholderForProject(
  name: string | null | undefined,
): string {
  const trimmed = name?.trim();
  if (!trimmed) return "Ask Pearl";
  const label =
    trimmed.length > COMPOSER_PLACEHOLDER_NAME_MAX
      ? `${trimmed.slice(0, COMPOSER_PLACEHOLDER_NAME_MAX - 1)}…`
      : trimmed;
  return `Message ${label}`;
}

// The placeholder color is a class to prop mapping that reads the CSSOM, so it applies from the first render after hydration.
export const DefaultComposerInput: FC<{ autoFocus?: boolean }> = ({
  autoFocus,
}) => {
  const hydrated = useHydrated();
  const aui = useAui();
  const storeText = useAuiState((s) => s.composer.text);
  const {
    activeProjectId,
    activeCustomAgent,
    activeBuiltinSpecialistKey,
  } = useActiveChat();
  const projectsQuery = useQuery({
    queryKey: queryKeys.projects,
    queryFn: fetchProjects,
    enabled: Boolean(activeProjectId),
    staleTime: DOMAIN_LIST_STALE_MS,
  });
  const placeholder = useMemo(() => {
    if (activeCustomAgent?.name) {
      return composerPlaceholderForProject(activeCustomAgent.name);
    }
    if (activeBuiltinSpecialistKey) {
      const label =
        builtinSpecialistBySlug(activeBuiltinSpecialistKey)?.label ??
        activeBuiltinSpecialistKey;
      return composerPlaceholderForProject(label);
    }
    if (!activeProjectId) return "Ask Pearl";
    const name = projectsQuery.data?.find(
      (project) => project.id === activeProjectId,
    )?.name;
    // Keep “Message …” once a project is attached, even before the name loads.
    return composerPlaceholderForProject(name ?? "project");
  }, [
    activeBuiltinSpecialistKey,
    activeCustomAgent?.name,
    activeProjectId,
    projectsQuery.data,
  ]);
  const expandedHeight = useContext(ComposerInputHeightContext);
  const keyboardHeight = useContext(KeyboardHeightContext);
  const keyboardSpan = useContext(KeyboardSpanContext);
  const chromeApi = useComposerChrome();
  const mentionApi = useComposerMention();
  const { width: windowWidth } = useWindowDimensions();
  // Draft parts keep project chips out of the TextInput. The store holds the
  // serialized directive string; ignore echo of our own publishes, clear on
  // empty store (send), and re-parse any other external write.
  const [parts, setParts] = useState<ComposerDraftPart[]>(() =>
    draftPartsFromText(storeText),
  );
  const publishedRef = useRef(storeText);
  const awaitingEchoRef = useRef(false);
  const partsRef = useRef(parts);
  partsRef.current = parts;
  const nativeInput = useRef<TextInputInstance>(null);
  const [inputScrolls, setInputScrolls] = useState(false);
  const heightTarget = useRef(COMPOSER_EXPANDED_INPUT_MIN);
  const textOpenTarget = useRef(0);

  const lastPart = parts[parts.length - 1];
  const activeText = lastPart?.kind === "text" ? lastPart.text : "";
  const leadingParts = parts.slice(0, -1);
  const hasChips = leadingParts.some((part) => part.kind === "project");
  const isBlank = !hasChips && activeText.length === 0;
  const mentionQuery = trailingMentionQuery(activeText);

  const publishParts = useCallback(
    (nextParts: ComposerDraftPart[]) => {
      const normalized =
        nextParts.length > 0 && nextParts[nextParts.length - 1]?.kind === "text"
          ? nextParts
          : [...nextParts, { kind: "text" as const, text: "" }];
      const serialized = serializeDraftParts(normalized);
      publishedRef.current = serialized;
      awaitingEchoRef.current = true;
      partsRef.current = normalized;
      setParts(normalized);
      aui.composer.setText(serialized);
    },
    [aui],
  );

  const settleHeight = (next: number) => {
    if (!expandedHeight || Math.abs(heightTarget.current - next) < 1) return;
    heightTarget.current = next;
    expandedHeight.value = withTiming(next, COMPOSER_SIZE_TIMING);
  };
  const settleTextOpen = (open: number) => {
    if (!chromeApi || textOpenTarget.current === open) return;
    textOpenTarget.current = open;
    chromeApi.textExpanded.value = withTiming(open, COMPOSER_SIZE_TIMING);
  };

  useEffect(() => {
    if (storeText === publishedRef.current) {
      awaitingEchoRef.current = false;
      return;
    }
    if (awaitingEchoRef.current && storeText !== "") return;
    publishedRef.current = storeText;
    awaitingEchoRef.current = false;
    setParts(draftPartsFromText(storeText));
  }, [storeText]);

  useEffect(() => {
    mentionApi?.setMenu({
      open: mentionQuery !== null,
      query: mentionQuery ?? "",
    });
  }, [mentionApi, mentionQuery]);

  useEffect(() => {
    if (!mentionApi) return;
    mentionApi.registerSelectHandler((project) => {
      const next = insertProjectMention(partsRef.current, {
        id: project.id,
        label: project.name,
      });
      publishParts(next);
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(
        () => {},
      );
      requestAnimationFrame(() => nativeInput.current?.focus());
    });
    return () => mentionApi.registerSelectHandler(null);
  }, [mentionApi, publishParts]);

  // Own height from wrapped line count. iOS content-size reports the current
  // frame and restarts withTiming against that estimate (flash on wrap, stuck
  // tall on delete), so do not settle from onContentSizeChange.
  useEffect(() => {
    if (!expandedHeight) return;
    if (isBlank) {
      settleHeight(COMPOSER_EXPANDED_INPUT_MIN);
      settleTextOpen(0);
      setInputScrolls((current) => (current ? false : current));
      return;
    }
    const { height, lines } = estimateComposerInputHeight({
      text: activeText,
      windowWidth,
      hasChips,
    });
    settleHeight(height);
    settleTextOpen(lines > 1 || hasChips ? 1 : 0);
    const atMax = height >= COMPOSER_EXPANDED_INPUT_MAX;
    setInputScrolls((current) => (current === atMax ? current : atMax));
  }, [
    activeText,
    expandedHeight,
    hasChips,
    isBlank,
    windowWidth,
    chromeApi,
  ]);

  const placeholderColor =
    Platform.OS === "ios"
      ? "accent-muted-foreground/85"
      : "accent-muted-foreground/60";
  const iosPadStyle = useAnimatedStyle(() => {
    const progress = composerChromeProgress(
      keyboardHeight?.value ?? 0,
      chromeApi?.stickyExpanded.value ?? 0,
      keyboardSpan?.value ?? COMPOSER_MORPH_RANGE,
      chromeApi?.textExpanded.value ?? 0,
    );
    return {
      paddingTop: interpolate(
        progress,
        [0, 1],
        [COMPOSER_COLLAPSED_INPUT_PAD_Y, 6],
      ),
      paddingBottom: interpolate(
        progress,
        [0, 1],
        [COMPOSER_COLLAPSED_INPUT_PAD_Y, 2],
      ),
    };
  });
  const scheme = useColorScheme();
  const placeholderInk =
    scheme === "dark" ? "rgba(235,235,245,0.62)" : "rgba(60,60,67,0.55)";
  const placeholderStyle = useAnimatedStyle(() => {
    const width = composerWidthProgress(
      chromeApi?.widthProgress.value ?? 0,
      chromeApi?.stickyExpanded.value ?? 0,
      chromeApi?.textExpanded.value ?? 0,
    );
    return {
      opacity: composerPlaceholderOpacity(width),
      transform: [
        {
          translateY: interpolate(
            width,
            [0, 1],
            [COMPOSER_COLLAPSED_INPUT_PAD_Y - 6, 0],
          ),
        },
      ],
    };
  });
  const composerTypeStyle = {
    fontSize: TEXT_METRICS.label.fontSize,
    lineHeight: 22,
  } as const;

  useEffect(() => {
    if (!autoFocus) return;
    const timer = setTimeout(() => nativeInput.current?.focus(), 40);
    return () => clearTimeout(timer);
  }, [autoFocus]);

  useEffect(() => {
    return registerComposerInputFocus(() => {
      nativeInput.current?.focus();
    });
  }, []);

  const [hideCaret, setHideCaret] = useState(false);
  const applyHideCaret = useCallback((hidden: boolean) => {
    setHideCaret(hidden);
  }, []);
  useAnimatedReaction(
    () => chromeApi?.keyboardDragging.value ?? 0,
    (dragging, previous) => {
      if (dragging === previous) return;
      runOnJS(applyHideCaret)(dragging > 0);
    },
  );

  const onChangeText = (next: string) => {
    const head = partsRef.current.slice(0, -1);
    publishParts([...head, { kind: "text", text: next }]);
    if (next.length === 0 && head.length === 0) {
      setInputScrolls(false);
      settleHeight(COMPOSER_EXPANDED_INPUT_MIN);
      settleTextOpen(0);
    }
  };

  const onKeyPress = (event: TextInputKeyPressEvent) => {
    if (event.nativeEvent.key !== "Backspace") return;
    if (activeText.length > 0) return;
    const next = deleteChipBeforeCaret(partsRef.current);
    if (!next) return;
    event.preventDefault?.();
    publishParts(next);
  };

  const inputClassName = cn(
    "aui-composer-input web:resize-none web:outline-none",
    textVariants({ variant: "label" }),
    "leading-[22px]",
    hasChips ? "min-w-[48px] flex-1 py-0.5 pl-1 pr-2" : "h-full w-full pl-2 pr-2",
  );

  const field = (
    <AnimatedTextInput
      ref={nativeInput}
      value={activeText}
      onBlur={() => {
        // Do not close the @ menu here — a menu tap blurs the field first and
        // would unmount the row before onPress. The menu closes when the
        // trailing @query clears or a project is picked.
        if (KeyboardController.isVisible()) return;
        chromeApi?.scheduleCollapse();
      }}
      onChangeText={onChangeText}
      onKeyPress={onKeyPress}
      scrollEnabled={inputScrolls}
      placeholder=""
      placeholderTextColorClassName={hydrated ? placeholderColor : undefined}
      className={inputClassName}
      multiline
      textAlignVertical="top"
      accessibilityLabel={placeholder}
      caretHidden={hideCaret}
      style={[
        hasChips ? undefined : iosPadStyle,
        composerTypeStyle,
        hasChips ? { minHeight: 28 } : undefined,
      ]}
    />
  );

  return (
    <View className="relative min-h-full w-full justify-center">
      {hasChips ? (
        <View className="w-full flex-row flex-wrap items-center gap-1 px-1 pt-1">
          {leadingParts.map((part, index) =>
            part.kind === "project" ? (
              <ProjectMentionChip
                key={`chip-${part.id}-${index}`}
                name={part.label}
              />
            ) : part.text.length > 0 ? (
              <Text
                key={`text-${index}`}
                variant="label"
                className="text-foreground leading-[22px]"
              >
                {part.text}
              </Text>
            ) : null,
          )}
          {field}
        </View>
      ) : (
        <>
          {field}
          {isBlank ? (
            <Animated.Text
              pointerEvents="none"
              numberOfLines={1}
              style={[
                placeholderStyle,
                composerTypeStyle,
                {
                  position: "absolute",
                  left: 8,
                  top: 6,
                  maxWidth: Math.max(
                    80,
                    windowWidth -
                      COMPOSER_MINIMIZED_EDGE * 2 -
                      COMPOSER_SHELL_PAD_X * 2 -
                      COMPOSER_CHIP * 2 -
                      COMPOSER_ROW_GAP * 2 -
                      16,
                  ),
                  color: placeholderInk,
                },
              ]}
            >
              {placeholder}
            </Animated.Text>
          ) : null}
        </>
      )}
    </View>
  );
};