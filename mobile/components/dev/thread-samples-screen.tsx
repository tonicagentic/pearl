import { useMemo, useRef, useState, type ComponentRef } from "react";
import { Platform, Pressable, ScrollView, Text, TextInput, View } from "react-native";
import { Stack, router, useLocalSearchParams } from "expo-router";
import {
  AssistantRuntimeProvider,
  useExternalStoreRuntime,
  type ToolCallMessagePartProps,
} from "@assistant-ui/react-native";
import { ChevronLeftIcon } from "@/components/ui/icons";
import { SafeAreaView } from "react-native-safe-area-context";
import { useCSSVariable } from "uniwind";

import { Thread } from "@/components/assistant-ui/elements/thread.aui";
import { ToolFallback } from "@/components/assistant-ui/elements/tool-fallback";
import { SubagentRunsProvider } from "@/components/assistant-ui/elements/task-card.aui";
import { Icon } from "@/components/ui/icon";
import { EveEventsProvider } from "@/src/chat/eve-events";
import { useStableHeaderHeight } from "@/src/use-stable-header-height";
import {
  THREAD_SAMPLES,
  threadSample,
  type ThreadSample,
  type ThreadSampleId,
} from "@/src/thread-samples";

function leaveSamples() {
  if (router.canGoBack()) router.back();
  else router.replace("/");
}

/** Dev-only ToolFallback that always offers Allow/Deny for parked fixtures. */
function SampleToolFallback(props: ToolCallMessagePartProps) {
  const respondToApproval =
    props.respondToApproval ??
    (async () => {
      /* fixture — no session to continue */
    });
  return <ToolFallback {...props} respondToApproval={respondToApproval} />;
}

function SampleSwitcher({ id }: { id: ThreadSampleId }) {
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const [filter, setFilter] = useState("");
  const query = filter.trim().toLowerCase();
  const matches = THREAD_SAMPLES.filter((sample) =>
    `${sample.label} ${sample.id}`.toLowerCase().includes(query),
  );

  return (
    <View className="flex-row items-center gap-2 border-b border-border/60 py-2 pl-3">
      <TextInput
        accessibilityLabel="Find sample by name or ID"
        placeholder="Find sample"
        autoCorrect={false}
        autoCapitalize="none"
        clearButtonMode="while-editing"
        className="h-10 w-28 rounded-xl bg-muted px-2 text-sm text-foreground"
        value={filter}
        onChangeText={(text) => {
          scroll.current?.scrollTo({ x: 0, animated: false });
          setFilter(text);
        }}
      />
      <ScrollView
        ref={scroll}
        horizontal
        keyboardShouldPersistTaps="handled"
        showsHorizontalScrollIndicator={false}
        contentContainerClassName="items-center gap-2 pr-4"
      >
        {matches.length === 0 && <Text className="text-muted-foreground">No matches</Text>}
        {matches.map((entry) => {
          const selected = entry.id === id;
          return (
            <Pressable
              key={entry.id}
              testID={`sample-${entry.id}`}
              accessibilityRole="button"
              accessibilityState={{ selected }}
              onLayout={
                selected && !query
                  ? ({ nativeEvent }) => {
                      scroll.current?.scrollTo({
                        x: Math.max(0, nativeEvent.layout.x - 32),
                        animated: false,
                      });
                    }
                  : undefined
              }
              className={`min-h-10 justify-center rounded-full px-3 ${
                selected ? "bg-foreground" : "bg-muted"
              }`}
              onPress={() => router.setParams({ id: entry.id })}
            >
              <Text className={`text-xs font-medium ${selected ? "text-background" : "text-foreground"}`}>
                {entry.label}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>
    </View>
  );
}

function SampleThread({
  sample,
  topInset,
}: {
  sample: ThreadSample;
  topInset: number;
}) {
  const adapter = useMemo(
    () => ({
      messages: [...sample.messages],
      convertMessage: (message: (typeof sample.messages)[number]) => message,
      isRunning: false,
      isDisabled: true,
      isSendDisabled: true,
      onNew: async () => {
        /* samples are read-only */
      },
    }),
    [sample],
  );
  const runtime = useExternalStoreRuntime(adapter);

  const waitingAction = sample.waitingAction
    ? sample.waitingAction.kind === "questions"
      ? {
          ...sample.waitingAction,
          onRespond: async () => {
            /* fixture — no session to continue */
          },
          onSkip: async () => {
            /* fixture — local Skip still advances the pager */
          },
        }
      : {
          ...sample.waitingAction,
          onRespond: async () => {
            /* fixture — no session to continue */
          },
        }
    : null;

  return (
    <EveEventsProvider events={sample.durationEvents}>
      <SubagentRunsProvider>
        <AssistantRuntimeProvider runtime={runtime}>
          <Thread
            autoFocus={false}
            chromeRevealed
            contentPaddingTop={topInset + 16}
            conversationId={`sample:${sample.id}`}
            components={{ ToolFallback: SampleToolFallback }}
            waitingAction={waitingAction}
          />
        </AssistantRuntimeProvider>
      </SubagentRunsProvider>
    </EveEventsProvider>
  );
}

/** Read-only dev route, e.g. pearl:///thread-samples?id=coder-handoff&clean=1. */
export default function ThreadSamplesScreen() {
  const params = useLocalSearchParams<{ id?: string | string[]; clean?: string | string[] }>();
  const id = Array.isArray(params.id) ? params.id[0] : params.id;
  const clean = (Array.isArray(params.clean) ? params.clean[0] : params.clean) === "1";
  const sample = THREAD_SAMPLES.find((entry) => entry.id === id) ?? threadSample("approve");
  const headerHeight = useStableHeaderHeight();
  const backgroundColor = useCSSVariable("--color-background") as string | undefined;
  const foregroundColor = useCSSVariable("--color-foreground") as string | undefined;

  return (
    <SafeAreaView
      style={{ flex: 1, backgroundColor, paddingTop: clean ? 0 : headerHeight }}
      edges={["bottom"]}
    >
      <Stack.Screen
        options={{
          title: clean ? sample.label : "Thread samples",
          headerShown: true,
          headerTransparent: Platform.OS === "ios",
          headerBackVisible: false,
          headerTintColor: foregroundColor,
          headerRight: clean ? undefined : () => (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="View without sample picker"
              className="h-10 justify-center px-2"
              onPress={() => router.push({
                pathname: "/thread-samples",
                params: { id: sample.id, clean: "1" },
              })}
            >
              <Text className="font-medium text-foreground">View</Text>
            </Pressable>
          ),
          // iOS: omit headerStyle so the system glass bar paints.
          ...(Platform.OS === "ios"
            ? {}
            : backgroundColor
              ? { headerStyle: { backgroundColor } }
              : {}),
          // Always show a back control — deep links / replace leave no stack history.
          headerLeft: () => (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Back"
              hitSlop={12}
              onPress={leaveSamples}
              className="size-10 items-center justify-center"
            >
              <Icon as={ChevronLeftIcon} className="size-6 text-foreground" />
            </Pressable>
          ),
        }}
      />
      {!clean && <SampleSwitcher key={`picker-${sample.id}`} id={sample.id} />}
      {/* In clean mode the thread itself scrolls under the native header. */}
      <SampleThread key={sample.id} sample={sample} topInset={clean ? headerHeight : 0} />
    </SafeAreaView>
  );
}
