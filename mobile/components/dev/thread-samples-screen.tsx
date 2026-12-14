import { useEffect, useMemo, useState } from "react";
import { Platform, Pressable, ScrollView, Text, View } from "react-native";
import { Stack, router, useLocalSearchParams } from "expo-router";
import {
  AssistantRuntimeProvider,
  useExternalStoreRuntime,
  type ToolCallMessagePartProps,
} from "@assistant-ui/react-native";
import { ChevronLeftIcon } from "lucide-react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { useCSSVariable } from "uniwind";

import { Thread } from "@/components/assistant-ui/elements/thread.aui";
import { ToolFallback } from "@/components/assistant-ui/elements/tool-fallback";
import { TimelineDurationEventsProvider } from "@/components/assistant-ui/elements/session-timeline";
import { Icon } from "@/components/ui/icon";
import {
  THREAD_SAMPLES,
  threadSample,
  type ThreadSampleId,
} from "@/src/thread-samples";

function isThreadSampleId(value: string): value is ThreadSampleId {
  return THREAD_SAMPLES.some((sample) => sample.id === value);
}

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

/**
 * Dev smoke for thread item styling — open from Samples in the home list,
 * or via pearl:///thread-samples. Never writes to /api/chats.
 */
export default function ThreadSamplesScreen() {
  const params = useLocalSearchParams<{ readonly id?: string | string[] }>();
  const paramId = Array.isArray(params.id) ? params.id[0] : params.id;
  const initialId =
    typeof paramId === "string" && isThreadSampleId(paramId) ? paramId : "approve";
  const [sampleId, setSampleId] = useState<ThreadSampleId>(initialId);
  useEffect(() => {
    setSampleId(initialId);
  }, [initialId]);
  const sample = threadSample(sampleId);
  const insets = useSafeAreaInsets();
  const backgroundColor = useCSSVariable("--color-background") as
    | string
    | undefined;
  const foregroundColor = useCSSVariable("--color-foreground") as
    | string
    | undefined;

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
    <SafeAreaView style={{ flex: 1, backgroundColor }} edges={["bottom"]}>
      <Stack.Screen
        options={{
          title: "Thread samples",
          headerShown: true,
          headerBackVisible: false,
          headerTintColor: foregroundColor,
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
      {/* Single-row horizontal chip bar under the native nav header. */}
      <View
        className="border-border/60 border-b"
        style={{
          backgroundColor,
          paddingTop: Platform.OS === "ios" ? insets.top + 48 : 8,
          zIndex: 2,
          elevation: 2,
        }}
      >
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerClassName="flex-row items-center gap-2 px-4 pb-2.5 pt-1"
        >
          {THREAD_SAMPLES.map((entry) => {
            const selected = entry.id === sampleId;
            return (
              <Pressable
                key={entry.id}
                accessibilityRole="button"
                accessibilityState={{ selected }}
                hitSlop={8}
                className={
                  selected
                    ? "bg-foreground rounded-full px-3 py-1.5"
                    : "bg-muted rounded-full px-3 py-1.5"
                }
                onPress={() => setSampleId(entry.id)}
              >
                <Text
                  className={
                    selected
                      ? "text-background text-xs font-medium"
                      : "text-foreground text-xs font-medium"
                  }
                >
                  {entry.label}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>
      </View>
      <TimelineDurationEventsProvider events={sample.durationEvents}>
        <AssistantRuntimeProvider runtime={runtime}>
          <Thread
            autoFocus={false}
            chromeRevealed
            // Samples sit under solid header + mode chips, not a transparent nav.
            contentPaddingTop={16}
            conversationId={`sample:${sample.id}`}
            components={{ ToolFallback: SampleToolFallback }}
            waitingAction={waitingAction}
          />
        </AssistantRuntimeProvider>
      </TimelineDurationEventsProvider>
    </SafeAreaView>
  );
}
