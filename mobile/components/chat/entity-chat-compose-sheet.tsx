import { useEffect, useState, type ComponentType } from "react";
import { ActivityIndicator, Pressable, TextInput, View } from "react-native";
import { BottomSheet, RNHostView } from "@expo/ui";
import { FolderIcon, TargetIcon, XIcon, type LucideIcon } from "lucide-react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useCSSVariable } from "uniwind";

import { Icon } from "@/components/ui/icon";
import { Text, textVariants } from "@/components/ui/text";
import { cn } from "@/lib/utils";
import { usePearlScreenBackground } from "@/src/navigation-theme";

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
  const insets = useSafeAreaInsets();
  const backgroundColor = usePearlScreenBackground();
  const placeholderColor = useCSSVariable("--color-muted-foreground") as
    | string
    | undefined;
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
  const ChipIcon: ComponentType<{ className?: string }> =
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
    <BottomSheet
      isPresented={open}
      onDismiss={onClose}
      snapPoints={["half", "full"]}
      containerColor={backgroundColor}
      contentPadding={{ top: 4, left: 0, right: 0, bottom: 0 }}
    >
      <RNHostView>
        <View className="flex-1 px-5 pt-1">
          <View className="mb-3 flex-row items-center">
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Close"
              hitSlop={8}
              className="h-10 w-10 items-center justify-center rounded-full bg-muted/60 active:opacity-80"
              onPress={onClose}
            >
              <Icon as={XIcon} className="size-5 text-foreground" />
            </Pressable>
            <View
              pointerEvents="none"
              className="absolute inset-x-0 items-center justify-center"
            >
              <Text variant="label" weight="semibold">
                New chat
              </Text>
            </View>
            <View className="h-10 w-10" />
          </View>

          <View className="mb-3 flex-row items-center gap-2 border-b border-border/40 pb-3">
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
            <Text variant="secondary" tone="destructive" className="mb-2">
              {error}
            </Text>
          ) : null}

          <TextInput
            accessibilityLabel="Message"
            autoFocus
            className={cn(
              "min-h-[120px] flex-1 py-1",
              textVariants({ variant: "body" }),
            )}
            editable={!busy}
            multiline
            onChangeText={setDraft}
            placeholder="Message"
            placeholderTextColor={placeholderColor}
            textAlignVertical="top"
            value={draft}
          />

          <View
            className="flex-row justify-end pt-2"
            style={{ paddingBottom: Math.max(insets.bottom, 12) }}
          >
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Send"
              disabled={!canSend}
              className={cn(
                "min-h-11 min-w-20 items-center justify-center rounded-full px-5",
                canSend ? "bg-foreground" : "bg-muted",
              )}
              onPress={submit}
            >
              {busy ? (
                <ActivityIndicator size="small" />
              ) : (
                <Text
                  variant="caption"
                  weight="medium"
                  className={canSend ? "text-background" : undefined}
                >
                  Send
                </Text>
              )}
            </Pressable>
          </View>
        </View>
      </RNHostView>
    </BottomSheet>
  );
}
