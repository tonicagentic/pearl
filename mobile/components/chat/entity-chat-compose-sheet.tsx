import { useEffect, useState } from "react";
import { View } from "react-native";
import { FolderIcon, TargetIcon, type LucideIcon } from "@/components/ui/icons";

import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { PlatformSheet } from "@/components/ui/platform-sheet";
import { Text, TEXT_METRICS } from "@/components/ui/text";
import { TextField } from "@/components/ui/text-field";

/**
 * iMessage-style new-chat sheet for a goal or project chip.
 * Does not create or send until the user taps Send.
 */
export function EntityChatComposeSheet({
  open,
  onClose,
  entityTitle,
  entityKind = "goal",
  chipIcon,
  onSend,
}: {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly entityTitle: string;
  readonly entityKind?: "goal" | "project";
  readonly chipIcon?: LucideIcon;
  readonly onSend: (message: string) => Promise<void>;
}) {
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setDraft("");
    setBusy(false);
    setError(null);
  }, [open]);

  const canSend = draft.trim().length > 0 && !busy;
  const fallbackLabel = entityKind === "project" ? "Project" : "Goal";
  const chipLabel = entityTitle.trim() || fallbackLabel;
  const ChipIcon: LucideIcon =
    chipIcon ?? (entityKind === "project" ? FolderIcon : TargetIcon);

  const submit = () => {
    const message = draft.trim();
    if (!message || busy) return;
    setBusy(true);
    setError(null);
    void onSend(message)
      .then(() => {
        setDraft("");
        onClose();
      })
      .catch((cause) => {
        setError(
          cause instanceof Error ? cause.message : "Could not start chat.",
        );
        setBusy(false);
      });
  };

  return (
    <PlatformSheet
      open={open}
      onClose={onClose}
      title="New chat"
      snapPoints={["half", "full"]}
    >
      <View className="gap-3">
        <View className="flex-row items-center gap-2 border-b border-border/40 pb-3">
          <Text variant="caption" className="shrink-0">
            To
          </Text>
          <View
            accessibilityLabel={`${fallbackLabel} ${chipLabel}`}
            className="min-w-0 flex-row items-center gap-1.5 rounded-full bg-muted/80 px-2.5 py-1"
          >
            <Icon as={ChipIcon} className="size-3.5 text-foreground" />
            <Text variant="secondary" weight="medium" numberOfLines={1}>
              @{chipLabel}
            </Text>
          </View>
        </View>

        {error ? (
          <Text variant="secondary" tone="destructive">
            {error}
          </Text>
        ) : null}

        <TextField
          variant="plain"
          accessibilityLabel="Message"
          autoFocus
          editable={!busy}
          multiline
          onChangeText={setDraft}
          placeholder="Message"
          style={{
            minHeight: 120,
            fontSize: TEXT_METRICS.body.fontSize,
            lineHeight: TEXT_METRICS.body.lineHeight,
          }}
          value={draft}
        />

        <View className="flex-row justify-end pt-2">
          <Button
            size="inline"
            label="Send"
            loading={busy}
            loadingLabel="Sending…"
            accessibilityLabel="Send"
            disabled={!canSend}
            onPress={submit}
          />
        </View>
      </View>
    </PlatformSheet>
  );
}
