import {
  Modal,
  Platform,
  Pressable,
  ScrollView,
  TextInput,
  View,
} from "react-native";
import { BottomSheet, RNHostView } from "@expo/ui";
import { BotIcon, PlusIcon, XIcon } from "lucide-react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useCSSVariable } from "uniwind";

import { Icon } from "@/components/ui/icon";
import { Text } from "@/components/ui/text";
import { usePearlScreenBackground } from "@/src/navigation-theme";
import type { ProjectDto } from "@/src/projects-client";
import type { AgentTemplateSummary } from "../../../lib/custom-agents/template-types";

/**
 * Full-height sheet: suggested templates + create-your-own form.
 * Uses the same fill RNHostView pattern as AgentSettingsModal (not
 * matchContents — that clips and stacks content on iOS).
 */
export function AgentsAddSheet({
  open,
  onClose,
  featured,
  templatesLoading,
  projects,
  projectId,
  onProjectIdChange,
  name,
  onNameChange,
  instructions,
  onInstructionsChange,
  busy,
  error,
  onAddTemplate,
  onCreate,
}: {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly featured: readonly AgentTemplateSummary[];
  readonly templatesLoading: boolean;
  readonly projects: readonly ProjectDto[];
  readonly projectId: string;
  readonly onProjectIdChange: (id: string) => void;
  readonly name: string;
  readonly onNameChange: (value: string) => void;
  readonly instructions: string;
  readonly onInstructionsChange: (value: string) => void;
  readonly busy: boolean;
  readonly error: string | null;
  readonly onAddTemplate: (row: AgentTemplateSummary) => void;
  readonly onCreate: () => void;
}) {
  const insets = useSafeAreaInsets();
  const backgroundColor = usePearlScreenBackground();
  const placeholderColor = useCSSVariable("--color-muted-foreground") as
    | string
    | undefined;

  const body = (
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
          Add agent
        </Text>
        <View className="h-10 w-10" />
      </View>

      <ScrollView
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        contentContainerClassName="gap-6 pb-8"
        contentContainerStyle={{
          paddingBottom: Math.max(insets.bottom, 16) + 24,
        }}
        style={{ flex: 1 }}
      >
        <Text variant="body" tone="muted">
          Pick a suggested role or create your own for a project.
        </Text>

        {error ? (
          <Text variant="secondary" tone="destructive">
            {error}
          </Text>
        ) : null}

        <View className="gap-2">
          <Text variant="label" weight="semibold">
            Suggested
          </Text>
          {templatesLoading ? (
            <Text variant="body" tone="muted">
              Loading…
            </Text>
          ) : featured.length === 0 ? (
            <Text variant="body" tone="muted">
              No suggested agents yet.
            </Text>
          ) : (
            featured.map((row) => (
              <View
                key={row.slug}
                className="flex-row items-center gap-3 rounded-xl border border-border bg-card px-3 py-3"
              >
                <Icon as={BotIcon} className="size-4 shrink-0 text-muted-foreground" />
                <View className="min-w-0 flex-1 gap-0.5">
                  <Text variant="label" weight="semibold" numberOfLines={1}>
                    {row.name}
                  </Text>
                  <Text variant="secondary" tone="muted" numberOfLines={2}>
                    {row.description}
                  </Text>
                </View>
                <Pressable
                  accessibilityRole="button"
                  disabled={busy}
                  className="shrink-0 rounded-lg border border-border px-3 py-1.5 active:opacity-80"
                  onPress={() => onAddTemplate(row)}
                >
                  <Text variant="secondary">
                    {row.addedChatId ? "Open" : busy ? "…" : "Add"}
                  </Text>
                </Pressable>
              </View>
            ))
          )}
        </View>

        <View className="gap-2">
          <Text variant="label" weight="semibold">
            Create your own
          </Text>
          {projects.length === 0 ? (
            <Text variant="body" tone="muted">
              Create a project first, then add an agent to it.
            </Text>
          ) : (
            <View className="gap-3 rounded-xl border border-border bg-card p-3">
              <View className="gap-1.5">
                <Text variant="secondary" tone="muted">
                  Project
                </Text>
                <View className="flex-row flex-wrap gap-2">
                  {projects.map((row) => (
                    <Pressable
                      key={row.id}
                      onPress={() => onProjectIdChange(row.id)}
                      className={`rounded-full border px-3 py-1.5 ${
                        projectId === row.id
                          ? "border-foreground bg-foreground"
                          : "border-border bg-background"
                      }`}
                    >
                      <Text
                        variant="secondary"
                        className={
                          projectId === row.id
                            ? "text-background"
                            : "text-muted-foreground"
                        }
                      >
                        {row.name}
                      </Text>
                    </Pressable>
                  ))}
                </View>
              </View>
              <TextInput
                className="min-h-11 rounded-lg border border-border bg-background px-3 text-foreground"
                maxLength={80}
                onChangeText={onNameChange}
                placeholder="Name"
                placeholderTextColor={placeholderColor}
                value={name}
              />
              <TextInput
                className="min-h-20 rounded-lg border border-border bg-background px-3 py-2 text-foreground"
                maxLength={20_000}
                multiline
                onChangeText={onInstructionsChange}
                placeholder="Standing instructions for this agent"
                placeholderTextColor={placeholderColor}
                textAlignVertical="top"
                value={instructions}
              />
              <Pressable
                accessibilityRole="button"
                disabled={busy || !name.trim() || !projectId}
                className="flex-row items-center justify-center gap-2 rounded-lg border border-border px-3 py-2.5 active:opacity-80"
                onPress={onCreate}
              >
                <Icon as={PlusIcon} className="size-4 text-foreground" />
                <Text variant="label" weight="semibold">
                  {busy ? "Creating…" : "Create agent"}
                </Text>
              </Pressable>
            </View>
          )}
        </View>
      </ScrollView>
    </View>
  );

  if (Platform.OS === "ios") {
    return (
      <BottomSheet
        isPresented={open}
        onDismiss={onClose}
        snapPoints={["full"]}
        containerColor={backgroundColor}
        contentPadding={{ top: 4, left: 0, right: 0, bottom: 0 }}
      >
        <RNHostView>{body}</RNHostView>
      </BottomSheet>
    );
  }

  return (
    <Modal
      visible={open}
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={onClose}
    >
      <View className="flex-1 bg-background pt-3">{body}</View>
    </Modal>
  );
}
