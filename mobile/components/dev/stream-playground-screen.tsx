import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { conversationOf, type SessionStoreSnapshot } from "eve/client";
import { Platform, Pressable, ScrollView, Text, View } from "react-native";
import { Stack, router, useLocalSearchParams } from "expo-router";
import {
  AssistantRuntimeProvider,
  useExternalStoreRuntime,
} from "@assistant-ui/react-native";
import { ChevronLeftIcon } from "@/components/ui/icons";
import { SafeAreaView } from "react-native-safe-area-context";
import { useCSSVariable } from "uniwind";

import { Thread } from "@/components/assistant-ui/elements/thread.aui";
import { TimelineDurationEventsProvider } from "@/components/assistant-ui/elements/session-timeline";
import { ConversationProvider } from "@/src/conversation-context";
import { useLiveReplyOverlay } from "@/components/chat/use-live-reply-overlay";
import { seedCatchUp, type HeldDelta } from "@/src/chat/catch-up";
import { createThreadSnapshotSelector } from "@/src/chat/thread-snapshot";
import { flushLiveReplyPublish, LiveReplyContext, pushLiveReplyDelta } from "@/src/live-reply-text";
import {
  beginLiveTrace, finishLiveTrace, traceLiveDelta, traceLiveTick,
} from "@/src/stream-trace";
import { toThreadMessages } from "@/src/eve-transport";
import { Icon } from "@/components/ui/icon";
import {
  STREAM_PLAY_SCENARIOS,
  eventTypeAt,
  rebaseEvents,
  streamPlayScenario,
  type StreamPlayScenarioId,
} from "@/src/stream-playground";

type Speed = 0.5 | 1 | 2;
type ReplaySnapshot = Pick<SessionStoreSnapshot, "messages" | "events" | "agents" | "status" | "error">;
const emptyReplay: ReplaySnapshot = {
  messages: [], events: [], agents: {}, status: "idle", error: undefined,
};

function leavePlayground() {
  if (router.canGoBack()) router.back();
  else router.replace("/");
}

function ControlPill({
  label,
  active,
  onPress,
}: {
  label: string;
  active?: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      className={`rounded-full border px-2 py-1.5 ${
        active
          ? "border-foreground bg-foreground"
          : "border-border bg-background"
      }`}
    >
      <Text
        className={`text-xs font-medium ${
          active ? "text-background" : "text-foreground"
        }`}
      >
        {label}
      </Text>
    </Pressable>
  );
}

const ScenarioPicker = memo(function ScenarioPicker({ id, select }: {
  id: StreamPlayScenarioId;
  select: (id: StreamPlayScenarioId) => void;
}) {
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerClassName="gap-2">
      {STREAM_PLAY_SCENARIOS.map((entry) => (
        <ControlPill key={entry.id} label={entry.title} active={entry.id === id}
          onPress={() => select(entry.id)} />
      ))}
    </ScrollView>
  );
});

/**
 * Dev stream playback — open from Settings (__DEV__ / unlocked) or
 * pearl:///stream-playground?replay=reference-media. Replays timed v27 fixtures through
 * conversationOf + toThreadMessages into the real Thread.
 */
export default function StreamPlaygroundScreen() {
  const backgroundColor = useCSSVariable("--color-background") as
    | string
    | undefined;
  const foregroundColor = useCSSVariable("--color-foreground") as
    | string
    | undefined;

  const { replay: requested } = useLocalSearchParams<{ replay?: string }>();
  const initial = STREAM_PLAY_SCENARIOS.find(({ id }) => id === requested);
  const [scenarioId, setScenarioId] =
    useState<StreamPlayScenarioId>(initial?.id ?? "reasoning-tools");
  const scenario = streamPlayScenario(scenarioId);
  const [conversation, setConversation] = useState(emptyReplay);
  const index = conversation.events.length;
  const [stopped, setStopped] = useState(false);
  const cursor = useRef(0);
  const held = useRef<HeldDelta[]>([]);
  const [summary, setSummary] = useState<ReturnType<typeof finishLiveTrace>>();
  const [playing, setPlaying] = useState(Boolean(initial));
  const [speed, setSpeed] = useState<Speed>(1);
  const [replayEpochMs, setReplayEpochMs] = useState<number>(() => Date.now());
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Bump to remount playback state when the scenario changes (avoids
  // setState-in-effect when switching pills).
  const [playbackKey, setPlaybackKey] = useState(0);
  const replay = useMemo(() => ({ playbackKey }), [playbackKey]);
  const events = useMemo(() => rebaseEvents(scenario.events, replayEpochMs), [replayEpochMs, scenario]);
  const selectSnapshot = useMemo(() => createThreadSnapshotSelector<ReplaySnapshot>(replay), [replay]);

  const clearTimer = useCallback(() => {
    if (timerRef.current != null) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const selectScenario = useCallback((id: StreamPlayScenarioId) => {
    clearTimer();
    cursor.current = 0;
    setSummary(undefined);
    setScenarioId(id);
    setConversation(emptyReplay);
    setStopped(false);
    setPlaying(false);
    setReplayEpochMs(Date.now());
    setPlaybackKey((key) => key + 1);
  }, [clearTimer]);

  const restart = useCallback(() => selectScenario(scenarioId), [selectScenario, scenarioId]);

  const advance = useCallback(() => {
    const entry = scenario.events[cursor.current];
    if (!entry) return;
    if (cursor.current === 0) {
      held.current = [];
      beginLiveTrace(replay, true);
    }
    cursor.current++;
    const { event } = entry;
    if (event.type === "content.delta" && (
      scenario.id.startsWith("reference-") ||
      ((scenario.id === "live-prose" || scenario.id === "reconnect") && event.data.partId === "t1")
    )) {
      const { partId, delta } = event.data;
      traceLiveDelta(replay, partId, delta.length);
      const fragment = { turnId: event.scope?.turnId, partId, delta };
      if (entry.catchUp) held.current.push(fragment);
      else pushLiveReplyDelta(replay, fragment);
    } else {
      flushLiveReplyPublish(replay);
    }
    // Between boundaries only the live subscriber may cause a render.
    if (event.meta.endOfLine !== false) {
      traceLiveTick(replay, "boundaries");
      const played = events.slice(0, cursor.current);
      const state = conversationOf(played);
      if (held.current.length) {
        seedCatchUp(replay, state.messages, held.current);
        held.current = [];
      }
      setConversation(selectSnapshot({
        events: played, messages: state.messages, agents: state.agents,
        status: cursor.current < events.length ? "busy" : "idle", error: undefined,
      }));
    }
    if (cursor.current === scenario.events.length) {
      setSummary(finishLiveTrace(replay));
      setPlaying(false);
    }
  }, [events, replay, scenario, selectSnapshot]);

  useEffect(() => {
    if (!playing) return;
    const start = performance.now();
    const offset = scenario.events[cursor.current]?.atMs ?? 0;
    const tick = () => {
      let next = scenario.events[cursor.current];
      while (next) {
        const delay = start + (next.atMs - offset) / speed - performance.now();
        if (delay > 0) {
          timerRef.current = setTimeout(tick, delay);
          return;
        }
        advance();
        next = scenario.events[cursor.current];
      }
    };
    timerRef.current = setTimeout(tick, 0);
    return clearTimer;
  }, [advance, clearTimer, playing, scenario, speed]);

  const isRunning =
    !stopped &&
    index > 0 &&
    index < scenario.events.length &&
    conversation.messages.some(
      (message) =>
        message.role === "assistant" && message.metadata?.status === "streaming",
    );
  const playedEvents = conversation.events;
  const base = useMemo(
    () => toThreadMessages(conversation, { isRunning, events: playedEvents }),
    [conversation, isRunning, playedEvents],
  );
  const messages = useLiveReplyOverlay(replay, conversation.messages, base);

  const adapter = useMemo(
    () => ({
      messages: [...messages],
      convertMessage: (message: (typeof messages)[number]) => message,
      isRunning,
      isDisabled: true,
      isSendDisabled: true,
      capabilities: { cancel: true },
      onCancel: async () => {
        clearTimer();
        flushLiveReplyPublish(replay);
        setStopped(true);
        setPlaying(false);
      },
      onNew: async () => {
        /* playback is read-only */
      },
    }),
    [clearTimer, isRunning, messages, replay],
  );
  const runtime = useExternalStoreRuntime(adapter);

  const phaseLabel =
    stopped ? "stopped" : index === 0
      ? "ready"
      : index >= scenario.events.length
        ? "settled"
        : eventTypeAt(scenario.events, index - 1);

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor }} edges={["bottom"]}>
      <Stack.Screen
        options={{
          title: "Stream playground",
          headerShown: true,
          headerTransparent: false,
          headerBackVisible: false,
          headerTintColor: foregroundColor,
          // iOS: omit headerStyle so the system glass bar paints.
          ...(Platform.OS === "ios"
            ? {}
            : backgroundColor
              ? { headerStyle: { backgroundColor } }
              : {}),
          headerLeft: () => (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Back"
              hitSlop={12}
              onPress={leavePlayground}
              className="size-10 items-center justify-center"
            >
              <Icon as={ChevronLeftIcon} className="size-6 text-foreground" />
            </Pressable>
          ),
        }}
      />

      <View className="gap-2 border-b border-border/60 px-3 py-2">
        <ScenarioPicker id={scenarioId} select={selectScenario} />
        <Text className="text-xs text-muted-foreground">
          {scenario.description}
        </Text>
        <View className="flex-row flex-wrap items-center gap-2">
          <ControlPill
            label={playing ? "Pause" : "Play"}
            active={playing}
            onPress={() => {
              if (stopped || index === 0 || index >= scenario.events.length) {
                restart();
                setPlaying(true);
                return;
              }
              setPlaying((prev) => !prev);
            }}
          />
          <ControlPill label="Restart" onPress={restart} />
          <ControlPill
            label="Step +1"
            onPress={() => {
              clearTimer();
              setPlaying(false);
              if (stopped) return;
              advance();
            }}
          />
          {([0.5, 1, 2] as const).map((value) => (
            <ControlPill
              key={value}
              label={`${value}x`}
              active={speed === value}
              onPress={() => setSpeed(value)}
            />
          ))}
        </View>
        <Text className="font-mono text-[11px] text-muted-foreground">
          {summary?.deltas
            ? `p95 ${summary.commitP95Ms ?? "–"} ms · ${summary.commits} commits · ${summary.uncommitted} pending`
            : `${phaseLabel} · ${index} / ${scenario.events.length}`}
        </Text>
      </View>

      <ConversationProvider
        conversation={conversation}
        waitKind={null}
      >
        <TimelineDurationEventsProvider events={playedEvents}>
          <AssistantRuntimeProvider runtime={runtime}>
            <LiveReplyContext.Provider value={replay}>
              <Thread key={playbackKey} autoFocus={false} contentPaddingTop={12} />
            </LiveReplyContext.Provider>
          </AssistantRuntimeProvider>
        </TimelineDurationEventsProvider>
      </ConversationProvider>
    </SafeAreaView>
  );
}
