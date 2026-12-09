import { useEffect, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Pressable,
  ScrollView,
  TextInput,
  View,
} from "react-native";
import { BottomSheet, RNHostView } from "@expo/ui";
import { CheckIcon, XIcon } from "lucide-react-native";
import { useCSSVariable } from "uniwind";

import { AgentConfigSections } from "@/components/custom-agents/agent-config-sections";
import { Icon } from "@/components/ui/icon";
import { Text, textVariants } from "@/components/ui/text";
import { cn } from "@/lib/utils";
import type { CustomAgentRef } from "@/src/chats-client";
import {
  deleteCustomAgentRequest,
  updateCustomAgentRequest,
} from "@/src/custom-agents-client";
import { usePearlScreenBackground } from "@/src/navigation-theme";

export function AgentSettingsModal({
  open,
  agent,
  onClose,
  onSaved,
  onDeleted,
}: {
  readonly open: boolean;
  readonly agent: CustomAgentRef | null;
  readonly onClose: () => void;
  readonly onSaved: (agent: CustomAgentRef) => void;
  readonly onDeleted?: (agentId: string) => void;
}) {
  const [name, setName] = useState(agent?.name ?? "");
  const [instructions, setInstructions] = useState(agent?.instructions ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const backgroundColor = usePearlScreenBackground();
  const placeholderColor = useCSSVariable("--color-muted-foreground") as
    | string
    | undefined;
  const canSubmit = Boolean(agent) && name.trim().length > 0 && !busy;

  useEffect(() => {
    if (!open || !agent) return;
    setName(agent.name);
    setInstructions(agent.instructions);
    setError(null);
    setBusy(false);
  }, [open, agent]);

  const submit = () => {
    if (!canSubmit || !agent) return;
    setBusy(true);
    setError(null);
    void updateCustomAgentRequest(agent.id, {
      name: name.trim(),
      instructions,
    })
      .then((row) => {
        onSaved({
          id: row.id,
          name: row.name,
          accent: row.accent,
          markShape: row.markShape,
          markTalk: row.markTalk,
          markBrows: row.markBrows,
          markGaze: row.markGaze,
          instructions: row.instructions,
        });
        onClose();
      })
      .catch((cause) => {
        setError(
          cause instanceof Error
            ? cause.message
            : "Could not save agent settings.",
        );
        setBusy(false);
      });
  };

  const confirmDelete = () => {
    if (!agent || busy) return;
    Alert.alert(
      `Delete ${agent.name}?`,
      "This agent and its chat will be removed. This cannot be undone.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Delete",
          style: "destructive",
          onPress: () => {
            setBusy(true);
            setError(null);
            void deleteCustomAgentRequest(agent.id)
              .then(() => {
                onDeleted?.(agent.id);
                onClose();
              })
              .catch((cause) => {
                setError(
                  cause instanceof Error
                    ? cause.message
                    : "Could not delete agent.",
                );
                setBusy(false);
              });
          },
        },
      ],
    );
  };

  return (
    <BottomSheet
      isPresented={open}
      onDismiss={onClose}
      snapPoints={["full"]}
      containerColor={backgroundColor}
      contentPadding={{ top: 4, left: 0, right: 0, bottom: 0 }}
    >
      <RNHostView>
        <View className="flex-1 px-5 pt-1">
          <View className="mb-3 flex-row items-center justify-between">
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Close"
              hitSlop={8}
              className="h-10 w-10 items-center justify-center rounded-full bg-muted/60 active:opacity-80"
              onPress={onClose}
            >
              <Icon as={XIcon} className="size-5 text-foreground" />
            </Pressable>
            <Text variant="label" weight="semibold">
              Agent settings
            </Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Save agent"
              hitSlop={8}
              className={`h-10 w-10 items-center justify-center rounded-full ${canSubmit ? "bg-foreground" : "bg-muted/60"}`}
              disabled={!canSubmit}
              onPress={submit}
            >
              {busy ? (
                <ActivityIndicator size="small" />
              ) : (
                <Icon
                  as={CheckIcon}
                  className={`size-5 ${canSubmit ? "text-background" : "text-muted-foreground"}`}
                />
              )}
            </Pressable>
          </View>

          <ScrollView
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
            contentContainerClassName="pb-8"
            style={{ flex: 1 }}
          >
            {error ? (
              <Text variant="secondary" tone="destructive" className="mb-3">
                {error}
              </Text>
            ) : null}
            <TextInput
              accessibilityLabel="Agent name"
              className={cn(
                "min-h-12 tracking-tight",
                textVariants({ variant: "display" }),
              )}
              maxLength={80}
              onChangeText={setName}
              placeholder="Agent name"
              placeholderTextColor={placeholderColor}
              value={name}
            />
            <TextInput
              accessibilityLabel="Standing instructions"
              className={cn("mt-2 min-h-28", textVariants({ variant: "body" }))}
              multiline
              onChangeText={setInstructions}
              placeholder="Standing instructions…"
              placeholderTextColor={placeholderColor}
              textAlignVertical="top"
              value={instructions}
            />
            {agent ? <AgentConfigSections agentId={agent.id} /> : null}

            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Delete agent"
              disabled={busy || !agent}
              className="mt-8 items-center rounded-xl border border-destructive/30 px-3 py-3 active:opacity-80"
              onPress={confirmDelete}
            >
              <Text variant="label" weight="semibold" tone="destructive">
                Delete agent
              </Text>
            </Pressable>
          </ScrollView>
        </View>
      </RNHostView>
    </BottomSheet>
  );
}
