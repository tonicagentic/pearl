import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  View,
} from "react-native";
import { router } from "expo-router";
import { BotIcon, SettingsIcon, SparklesIcon } from "lucide-react-native";

import { AgentsAddSheet } from "@/components/home/agents-add-sheet";
import { AgentSettingsModal } from "@/components/custom-agents/agent-settings-modal";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/error-state";
import { hubListContentBottom } from "@/components/ui/hub-list-padding";
import { Icon } from "@/components/ui/icon";
import { OfflineBanner } from "@/components/ui/offline-banner";
import { RetryBanner } from "@/components/ui/retry-banner";
import { TaskMagicPlusFab } from "@/components/tasks/task-magic-plus-fab";
import { Text } from "@/components/ui/text";
import { useActiveChat } from "@/src/chat-context";
import type { CustomAgentRef } from "@/src/chats-client";
import {
  createCustomAgentRequest,
  fetchCustomAgents,
  type CustomAgentDto,
} from "@/src/custom-agents-client";
import {
  addAgentFromTemplateRequest,
  fetchAgentTemplates,
} from "@/src/agent-templates-client";
import { useNetworkStatus } from "@/src/network-status";
import { fetchProjects, type ProjectDto } from "@/src/projects-client";
import {
  openAgentsAddSheet,
  registerAgentsAddSheetOpener,
} from "@/src/agents-add-sheet";
import { BUILTIN_SPECIALISTS } from "../../../lib/builtin-specialists/catalog";
import type { AgentTemplateSummary } from "../../../lib/custom-agents/template-types";
import { drawerSpecialistHref } from "@/src/overview-ui";

function toCustomAgentRef(row: CustomAgentDto): CustomAgentRef {
  return {
    id: row.id,
    name: row.name,
    accent: row.accent,
    markShape: row.markShape,
    markTalk: row.markTalk,
    markBrows: row.markBrows,
    markGaze: row.markGaze,
    instructions: row.instructions,
  };
}

/**
 * Pearl specialists + your agents. Suggested / create live in the Add sheet.
 * Used by the home Agents tab and the drawer Agents screen.
 */
export function AgentsHubBody({
  scrollable = true,
  contentBottom,
  specialistHref = drawerSpecialistHref,
  showAddFab = true,
}: {
  readonly scrollable?: boolean;
  readonly contentBottom?: number;
  /** Override for home-stack push (`overviewSpecialistHref`) vs drawer. */
  readonly specialistHref?: (slug: string) => string;
  /** Hide when the host chrome already exposes Add. */
  readonly showAddFab?: boolean;
} = {}) {
  const { selectChat } = useActiveChat();
  const { offline } = useNetworkStatus();
  const [agents, setAgents] = useState<readonly CustomAgentDto[] | null>(null);
  const [templates, setTemplates] = useState<
    readonly AgentTemplateSummary[] | null
  >(null);
  const [projects, setProjects] = useState<readonly ProjectDto[]>([]);
  const [projectId, setProjectId] = useState("");
  const [name, setName] = useState("");
  const [instructions, setInstructions] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [sheetError, setSheetError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [settingsAgent, setSettingsAgent] = useState<CustomAgentRef | null>(
    null,
  );
  const [settingsOpen, setSettingsOpen] = useState(false);

  const reload = useCallback(async () => {
    setLoading(true);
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
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  const openAdd = useCallback(() => {
    setSheetError(null);
    setAddOpen(true);
  }, []);

  const closeAdd = useCallback(() => {
    setAddOpen(false);
    setSheetError(null);
  }, []);

  useEffect(() => {
    registerAgentsAddSheetOpener(openAdd);
    return () => registerAgentsAddSheetOpener(null);
  }, [openAdd]);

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
        // Dedicated chat route so the session shows as this agent, not Pearl home.
        router.push("/chat", { withAnchor: true });
      }
    },
    [selectChat],
  );

  const addTemplate = useCallback(
    async (row: AgentTemplateSummary) => {
      if (row.addedChatId) {
        closeAdd();
        await openAgent(row.addedChatId);
        return;
      }
      if (!projectId) {
        setSheetError("Create a project first, then add an agent.");
        return;
      }
      setBusy(true);
      setSheetError(null);
      try {
        const created = await addAgentFromTemplateRequest(row.slug, projectId);
        await reload();
        closeAdd();
        await openAgent(created.chatId);
      } catch (cause) {
        setSheetError(
          cause instanceof Error ? cause.message : "Could not add agent.",
        );
      } finally {
        setBusy(false);
      }
    },
    [closeAdd, openAgent, projectId, reload],
  );

  const createAgent = useCallback(async () => {
    if (!projectId || !name.trim()) return;
    setBusy(true);
    setSheetError(null);
    try {
      const row = await createCustomAgentRequest({
        projectId,
        name: name.trim(),
        instructions: instructions.trim() || undefined,
      });
      setName("");
      setInstructions("");
      await reload();
      closeAdd();
      await openAgent(row.chatId);
    } catch (cause) {
      setSheetError(
        cause instanceof Error ? cause.message : "Could not create agent.",
      );
    } finally {
      setBusy(false);
    }
  }, [closeAdd, instructions, name, openAgent, projectId, reload]);

  const bottom =
    contentBottom ??
    (scrollable ? hubListContentBottom({ withFab: showAddFab }) : 8);

  const openSpecialist = useCallback(
    (slug: string) => {
      router.push(specialistHref(slug));
    },
    [specialistHref],
  );

  const showOfflineEmpty = offline && agents === null && !loading;

  const body = (
    <>
      <OfflineBanner compact className="px-0" />

      <Text variant="body" tone="muted">
        Pearl specialists for focused work, plus your project agents.
      </Text>

      {error && !offline && agents !== null ? (
        <RetryBanner message={error} onPress={() => void reload()} />
      ) : null}

      <View className="gap-2">
        <Text variant="label" weight="semibold">
          Pearl specialists
        </Text>
        <View className="flex-row flex-wrap gap-2">
          {BUILTIN_SPECIALISTS.map((row) => (
            <Pressable
              key={row.slug}
              accessibilityRole="button"
              accessibilityLabel={`${row.label}. ${row.description}`}
              className="min-w-[47%] flex-1 basis-[47%] flex-row items-center gap-2.5 rounded-xl border border-border bg-card px-3 py-3 active:opacity-80"
              onPress={() => openSpecialist(row.slug)}
            >
              <Icon
                as={SparklesIcon}
                className="size-4 shrink-0 text-muted-foreground"
              />
              <Text
                variant="label"
                weight="semibold"
                numberOfLines={1}
                className="min-w-0 flex-1"
              >
                {row.label}
              </Text>
            </Pressable>
          ))}
        </View>
      </View>

      <View className="gap-2">
        <Text variant="label" weight="semibold">
          Your agents
        </Text>
        {showOfflineEmpty ? (
          <ErrorState variant="offline" compact />
        ) : agents === null && loading ? (
          <ActivityIndicator className="mt-2" />
        ) : agents === null && error ? (
          <ErrorState
            variant="error"
            compact
            message={error}
            onRetry={() => void reload()}
            retrying={loading}
          />
        ) : agents === null ? (
          <ActivityIndicator className="mt-2" />
        ) : memberAgents.length === 0 ? (
          <EmptyState
            icon={BotIcon}
            title="No agents yet"
            description="Tap Add to pick a suggested role or create your own."
            action={{ label: "Add agent", onPress: openAdd }}
            variant="hub"
            className="py-8"
          />
        ) : (
          memberAgents.map((row) => (
            <View
              key={row.id}
              className="flex-row items-center gap-1 rounded-xl border border-border bg-card pr-1"
            >
              <Pressable
                accessibilityRole="button"
                className="min-w-0 flex-1 flex-row items-center gap-3 px-3 py-3 active:opacity-80"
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
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Settings for ${row.name}`}
                hitSlop={8}
                className="size-10 items-center justify-center rounded-full active:opacity-80"
                onPress={() => {
                  setSettingsAgent(toCustomAgentRef(row));
                  setSettingsOpen(true);
                }}
              >
                <Icon
                  as={SettingsIcon}
                  className="size-4 text-muted-foreground"
                />
              </Pressable>
            </View>
          ))
        )}
      </View>
    </>
  );

  const sheet = (
    <>
      <AgentsAddSheet
        open={addOpen}
        onClose={closeAdd}
        featured={featured}
        templatesLoading={templates === null && loading}
        projects={projects}
        projectId={projectId}
        onProjectIdChange={setProjectId}
        name={name}
        onNameChange={setName}
        instructions={instructions}
        onInstructionsChange={setInstructions}
        busy={busy}
        error={sheetError}
        onAddTemplate={(row) => void addTemplate(row)}
        onCreate={() => void createAgent()}
      />
      <AgentSettingsModal
        open={settingsOpen}
        agent={settingsAgent}
        onClose={() => {
          setSettingsOpen(false);
          setSettingsAgent(null);
        }}
        onSaved={(agent) => {
          setSettingsAgent(agent);
          setAgents((current) =>
            (current ?? []).map((row) =>
              row.id === agent.id
                ? {
                    ...row,
                    name: agent.name,
                    instructions: agent.instructions,
                    accent: agent.accent,
                    markShape: agent.markShape,
                    markTalk: agent.markTalk,
                    markBrows: agent.markBrows,
                    markGaze: agent.markGaze,
                  }
                : row,
            ),
          );
        }}
        onDeleted={(agentId) => {
          setAgents((current) =>
            (current ?? []).filter((row) => row.id !== agentId),
          );
          setSettingsAgent(null);
        }}
      />
    </>
  );

  if (!scrollable) {
    return (
      <View className="flex-1">
        <View className="gap-6">{body}</View>
        {showAddFab ? (
          <TaskMagicPlusFab
            accessibilityLabel="Add agent"
            hidden={addOpen}
            onPress={openAgentsAddSheet}
          />
        ) : null}
        {sheet}
      </View>
    );
  }

  return (
    <View className="flex-1 bg-background">
      <ScrollView
        className="flex-1"
        contentContainerClassName="gap-6 px-4 pt-2"
        contentContainerStyle={{ paddingBottom: bottom }}
        contentInsetAdjustmentBehavior="automatic"
        keyboardShouldPersistTaps="handled"
      >
        {body}
      </ScrollView>
      {showAddFab ? (
        <TaskMagicPlusFab
          accessibilityLabel="Add agent"
          hidden={addOpen}
          onPress={openAgentsAddSheet}
        />
      ) : null}
      {sheet}
    </View>
  );
}
