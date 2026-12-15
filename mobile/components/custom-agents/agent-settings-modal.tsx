import { useState } from "react";
import { ActivityIndicator, Alert, View } from "react-native";
import { CheckIcon } from "@/components/ui/icons";

import { AgentConfigSections } from "@/components/custom-agents/agent-config-sections";
import { Button } from "@/components/ui/button";
import { IconButton } from "@/components/ui/icon-button";
import { PlatformSheet } from "@/components/ui/platform-sheet";
import { Text, TEXT_METRICS, textVariants } from "@/components/ui/text";
import { TextField } from "@/components/ui/text-field";
import { cn } from "@/lib/utils";
import type { CustomAgentRef } from "@/src/chats-client";
import { useQueryClient } from "@tanstack/react-query";
import { agents } from "@/src/offline/settings";
import { useWorkspaceId } from "@/src/offline/workspace-cache";

export function AgentSettingsModal({
  open,
  agent,
  onClose,
}: {
  readonly open: boolean;
  readonly agent: CustomAgentRef | null;
  readonly onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const agentId = useWorkspaceId(agent?.id ?? "");
  const [name, setName] = useState(agent?.name ?? "");
  const [instructions, setInstructions] = useState(agent?.instructions ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const canSubmit = Boolean(agent) && name.trim().length > 0 && !busy;

  const submit = () => {
    if (!canSubmit || !agent) return;
    setBusy(true);
    setError(null);
    void agents.write(queryClient, {
      op: "edit",
      id: agentId,
      body: { name: name.trim(), instructions },
    })
      .then(onClose)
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
            void agents.write(queryClient, { op: "delete", id: agentId })
              .then(onClose)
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
    <PlatformSheet
      open={open}
      onClose={onClose}
      title="Agent settings"
      snapPoints={["full"]}
      headerRight={
        <IconButton
          label="Save agent"
          variant={canSubmit ? "filled" : "muted"}
          shape="circle"
          size="sm"
          disabled={!canSubmit}
          onPress={submit}
          icon={busy ? undefined : CheckIcon}
          iconSize={16}
          iconClassName={canSubmit ? undefined : "text-muted-foreground"}
        >
          {busy ? <ActivityIndicator size="small" /> : null}
        </IconButton>
      }
    >
      <View className="pb-4">
        {error ? (
          <Text variant="secondary" tone="destructive" className="mb-3">
            {error}
          </Text>
        ) : null}
        <TextField
          variant="plain"
          accessibilityLabel="Agent name"
          className={cn(
            "min-h-12 tracking-tight",
            textVariants({ variant: "display", includeSize: false }),
          )}
          style={{
            height: undefined,
            minHeight: 48,
            fontSize: TEXT_METRICS.display.fontSize,
            lineHeight: TEXT_METRICS.display.lineHeight,
          }}
          maxLength={80}
          onChangeText={setName}
          placeholder="Agent name"
          value={name}
        />
        <TextField
          variant="plain"
          accessibilityLabel="Standing instructions"
          className="mt-2"
          style={{
            minHeight: 112,
            fontSize: TEXT_METRICS.body.fontSize,
            lineHeight: TEXT_METRICS.body.lineHeight,
          }}
          multiline
          onChangeText={setInstructions}
          placeholder="Standing instructions…"
          value={instructions}
        />
        {agent ? <AgentConfigSections agentId={agentId} /> : null}

        <Button
          variant="destructive"
          label="Delete agent"
          accessibilityLabel="Delete agent"
          disabled={busy || !agent}
          className="mt-8"
          onPress={confirmDelete}
        />
      </View>
    </PlatformSheet>
  );
}
