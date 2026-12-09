import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  TextInput,
  View,
} from "react-native";
import { router } from "expo-router";
import { BotIcon, PlusIcon } from "lucide-react-native";
import { useCSSVariable } from "uniwind";

import { hubListContentBottom } from "@/components/ui/hub-list-padding";
import { Icon } from "@/components/ui/icon";
import { Text } from "@/components/ui/text";
import { useActiveChat } from "@/src/chat-context";
import {
  createCustomAgentRequest,
  fetchCustomAgents,
  type CustomAgentDto,
} from "@/src/custom-agents-client";
import {
  addAgentFromTemplateRequest,
  fetchAgentTemplates,
} from "@/src/agent-templates-client";
import { fetchProjects, type ProjectDto } from "@/src/projects-client";
import type { AgentTemplateSummary } from "../../../lib/custom-agents/template-types";

/**
 * Durable agents list + suggested catalog + simple create.
 * Used by the home Agents tab and the drawer Agents screen.
 */
export function AgentsHubBody({
  scrollable = true,
  contentBottom,
}: {
  readonly scrollable?: boolean;
  readonly contentBottom?: number;
} = {}) {
  const { selectChat } = useActiveChat();
  const [agents, setAgents] = useState<readonly CustomAgentDto[] | null>(null);
  const [templates, setTemplates] = useState<
    readonly AgentTemplateSummary[] | null
  >(null);
  const [projects, setProjects] = useState<readonly ProjectDto[]>([]);
  const [projectId, setProjectId] = useState("");
  const [name, setName] = useState("");
  const [instructions, setInstructions] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const placeholderColor = useCSSVariable("--color-muted-foreground") as
    | string
    | undefined;

  const reload = useCallback(async () => {
    setError(null);
    try {
      const [agentRows, templateRows, projectRows] = await Promise.all([
        fetchCustomAgents(),
        fetchAgentTemplates(),
        fetchProjects(),
      ]);
      setAgents(agentRows);
      setTemplates(templateRows);
      setProjects(projectRows);
      setProjectId((current) => current || projectRows[0]?.id || "");
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Could not load agents.",
      );
      setAgents((current) => current ?? []);
      setTemplates((current) => current ?? []);
    }
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  const memberAgents = useMemo(
    () => (agents ?? []).filter((row) => row.role !== "manager"),
    [agents],
  );

  const featured = useMemo(
    () =>
      (templates ?? [])
        .filter((row) => row.featured)
        .sort((a, b) => a.sortOrder - b.sortOrder),
    [templates],
  );

  const openAgent = useCallback(
    async (chatId: string) => {
      const ok = await selectChat(chatId);
      if (ok) {
        router.navigate("/");
      }
    },
    [selectChat],
  );

  const addTemplate = useCallback(
    async (row: AgentTemplateSummary) => {
      if (row.addedChatId) {
        await openAgent(row.addedChatId);
        return;
      }
      if (!projectId) {
        setError("Create a project first, then add an agent.");
        return;
      }
      setBusy(true);
      setError(null);
      try {
        const created = await addAgentFromTemplateRequest(row.slug, projectId);
        await reload();
        await openAgent(created.chatId);
      } catch (cause) {
        setError(
          cause instanceof Error ? cause.message : "Could not add agent.",
        );
      } finally {
        setBusy(false);
      }
    },
    [openAgent, projectId, reload],
  );

  const createAgent = useCallback(async () => {
    if (!projectId || !name.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const row = await createCustomAgentRequest({
        projectId,
        name: name.trim(),
        instructions: instructions.trim() || undefined,
      });
      setName("");
      setInstructions("");
      await reload();
      await openAgent(row.chatId);
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Could not create agent.",
      );
    } finally {
      setBusy(false);
    }
  }, [instructions, name, openAgent, projectId, reload]);

  const bottom =
    contentBottom ?? (scrollable ? hubListContentBottom({ withFab: false }) : 8);

  const body = (
    <>
      <Text variant="body" tone="muted">
        Durable teammates scoped to a project. Open one to resume its thread.
      </Text>

      {error ? (
        <Text variant="secondary" tone="destructive">
          {error}
        </Text>
      ) : null}

      <View className="gap-2">
        <Text variant="label" weight="semibold">
          Your agents
        </Text>
        {agents === null ? (
          <ActivityIndicator className="mt-2" />
        ) : memberAgents.length === 0 ? (
          <Text variant="body" tone="muted">
            No agents yet. Add a suggested role or create your own.
          </Text>
        ) : (
          memberAgents.map((row) => (
            <Pressable
              key={row.id}
              accessibilityRole="button"
              className="flex-row items-center gap-3 rounded-xl border border-border bg-card px-3 py-3 active:opacity-80"
              onPress={() => void openAgent(row.chatId)}
            >
              <Icon as={BotIcon} className="size-4 text-muted-foreground" />
              <View className="min-w-0 flex-1">
                <Text variant="label" weight="semibold" numberOfLines={1}>
                  {row.name}
                </Text>
                <Text variant="secondary" tone="muted" numberOfLines={1}>
                  {row.projectName ?? "Project"}
                </Text>
              </View>
            </Pressable>
          ))
        )}
      </View>

      <View className="gap-2">
        <Text variant="label" weight="semibold">
          Suggested agents
        </Text>
        {templates === null ? (
          <ActivityIndicator className="mt-2" />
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
              <Icon as={BotIcon} className="size-4 text-muted-foreground" />
              <View className="min-w-0 flex-1">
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
                className="rounded-lg border border-border px-3 py-1.5 active:opacity-80"
                onPress={() => void addTemplate(row)}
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
          Add your own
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
                    onPress={() => setProjectId(row.id)}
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
              onChangeText={setName}
              placeholder="Name"
              placeholderTextColor={placeholderColor}
              value={name}
            />
            <TextInput
              className="min-h-20 rounded-lg border border-border bg-background px-3 py-2 text-foreground"
              maxLength={20_000}
              multiline
              onChangeText={setInstructions}
              placeholder="Standing instructions for this agent"
              placeholderTextColor={placeholderColor}
              textAlignVertical="top"
              value={instructions}
            />
            <Pressable
              accessibilityRole="button"
              disabled={busy || !name.trim() || !projectId}
              className="flex-row items-center justify-center gap-2 rounded-lg border border-border px-3 py-2.5 active:opacity-80"
              onPress={() => void createAgent()}
            >
              <Icon as={PlusIcon} className="size-4 text-foreground" />
              <Text variant="label" weight="semibold">
                {busy ? "Creating…" : "Create agent"}
              </Text>
            </Pressable>
          </View>
        )}
      </View>
    </>
  );

  if (!scrollable) {
    return <View className="gap-6">{body}</View>;
  }

  return (
    <ScrollView
      className="flex-1 bg-background"
      contentContainerClassName="gap-6 px-4 pt-2"
      contentContainerStyle={{ paddingBottom: bottom }}
      contentInsetAdjustmentBehavior="automatic"
      keyboardShouldPersistTaps="handled"
    >
      {body}
    </ScrollView>
  );
}
