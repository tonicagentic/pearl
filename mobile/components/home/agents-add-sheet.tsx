import { Pressable, View } from "react-native";
import { BotIcon, PlusIcon } from "@/components/ui/icons";

import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { PlatformSheet } from "@/components/ui/platform-sheet";
import { Text } from "@/components/ui/text";
import { TextField } from "@/components/ui/text-field";
import type { ProjectDto } from "@/src/projects-client";
import type { AgentTemplateSummary } from "../../../lib/custom-agents/template-types";

/**
 * Full-height sheet: suggested templates + create-your-own form.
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
  return (
    <PlatformSheet
      open={open}
      onClose={onClose}
      title="Add agent"
      snapPoints={["full"]}
    >
      <View className="gap-6 pb-4">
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
                <Icon
                  as={BotIcon}
                  className="size-4 shrink-0 text-muted-foreground"
                />
                <View className="min-w-0 flex-1 gap-0.5">
                  <Text variant="label" weight="semibold" numberOfLines={1}>
                    {row.name}
                  </Text>
                  <Text variant="secondary" tone="muted" numberOfLines={2}>
                    {row.description}
                  </Text>
                </View>
                <Button
                  size="sm"
                  variant="secondary"
                  label={row.addedChatId ? "Open" : busy ? "…" : "Add"}
                  disabled={busy}
                  onPress={() => onAddTemplate(row)}
                  className="shrink-0"
                />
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
              <TextField
                size="compact"
                maxLength={80}
                onChangeText={onNameChange}
                placeholder="Name"
                value={name}
              />
              <TextField
                size="compact"
                maxLength={20_000}
                multiline
                onChangeText={onInstructionsChange}
                placeholder="Standing instructions for this agent"
                value={instructions}
              />
              <Button
                variant="secondary"
                icon={PlusIcon}
                label="Create agent"
                loading={busy}
                loadingLabel="Creating…"
                disabled={busy || !name.trim() || !projectId}
                onPress={onCreate}
              />
            </View>
          )}
        </View>
      </View>
    </PlatformSheet>
  );
}
