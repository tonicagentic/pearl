import { useEffect, useState, useSyncExternalStore } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ActivityIndicator, Pressable, View } from "react-native";

import { Button } from "@/components/ui/button";
import { Text } from "@/components/ui/text";
import { TextField } from "@/components/ui/text-field";
import { cn } from "@/lib/utils";
import {
  AGENT_INTEGRATION_IDS,
  AGENT_INTEGRATION_LABELS,
  type AgentIntegrationId,
} from "../../../lib/custom-agents/integrations";
import type { CustomAgentConfigBundle } from "../../../lib/custom-agents/template-types";
import { setCustomAgentIntegrationsRequest } from "@/src/agent-templates-client";
import { useNetworkStatus } from "@/src/network-status";
import { isTempId } from "@/src/offline-mutation-queue";
import { subscribeLocal } from "@/src/offline/store";
import {
  changeAgentConfig, configKey, emptyConfig, routinePending, syncAgentConfig,
} from "@/src/offline/agent-config";

type Save = (change: Parameters<typeof changeAgentConfig>[2], done?: () => void) => void;

type Section = "memories" | "skills" | "routines" | "integrations" | null;

const META: Record<
  Exclude<Section, null>,
  { readonly title: string; readonly subtitle: string }
> = {
  memories: { title: "Memories", subtitle: "Facts it already knows" },
  skills: { title: "Skills", subtitle: "Playbooks it can run" },
  routines: { title: "Routines", subtitle: "Jobs that run on their own" },
  integrations: { title: "Integrations", subtitle: "Apps it can use" },
};

/** Compact four-section config for the agent settings sheet. */
export function AgentConfigSections({
  agentId,
}: {
  readonly agentId: string;
}) {
  const [section, setSection] = useState<Section>(null);
  const client = useQueryClient();
  const { offline } = useNetworkStatus();
  const { data: config } = useQuery({
    queryKey: configKey(agentId),
    queryFn: () => emptyConfig,
    enabled: false,
    placeholderData: emptyConfig,
  });
  const [integrations, setIntegrations] = useState<CustomAgentConfigBundle["integrations"]>();
  const pending = useSyncExternalStore(subscribeLocal, () => routinePending(agentId), () => false);
  const [error, setError] = useState<string | null>(null);

  const handleError = (cause: unknown) => {
    setError(cause instanceof Error ? cause.message : "Could not save configuration.");
  };
  const save: Save = (change, done) => {
    setError(null);
    void changeAgentConfig(client, agentId, change).then(done).catch(handleError);
  };

  useEffect(() => {
    if (offline || isTempId(agentId)) return;
    const controller = new AbortController();
    void syncAgentConfig(client, agentId, controller.signal)
      .then((rows) => { if (rows) setIntegrations(rows); })
      .catch((cause) => { if (!controller.signal.aborted) handleError(cause); });
    return () => controller.abort();
  }, [agentId, client, offline]);

  const counts = {
    memories: config?.memories.length ?? 0,
    skills: config?.skills.length ?? 0,
    routines: config?.routines.length ?? 0,
    integrations: integrations?.length ?? 0,
  };

  return (
    <View className="mt-4 gap-2">
      <Text variant="label" weight="semibold">
        Configuration
      </Text>
      {pending && (
        <Text variant="secondary" tone="muted">
          Routine changes pending sync. Existing routines may still run on the server.
        </Text>
      )}
      {(Object.keys(META) as Exclude<Section, null>[]).map((key) => {
        const open = section === key;
        return (
          <View key={key} className="overflow-hidden rounded-xl border border-border">
            <Pressable
              className={cn(
                "flex-row items-center justify-between px-3 py-2.5 active:opacity-80",
                open && "bg-muted/40",
              )}
              onPress={() => setSection(open ? null : key)}
            >
              <View className="min-w-0 flex-1">
                <Text variant="label">{META[key].title}</Text>
                <Text variant="secondary" tone="muted">
                  {META[key].subtitle}
                </Text>
              </View>
              <Text variant="secondary" tone="muted">
                {counts[key]}
              </Text>
            </Pressable>
            {open ? (
              <View className="border-t border-border px-3 py-3">
                {!config ? (
                  <ActivityIndicator />
                ) : key === "memories" ? (
                  <Memories
                    memories={config.memories}
                    save={save}
                  />
                ) : key === "skills" ? (
                  <Skills
                    skills={config.skills}
                    save={save}
                  />
                ) : key === "routines" ? (
                  <Routines
                    routines={config.routines}
                    save={save}
                  />
                ) : offline || isTempId(agentId) || !integrations ? (
                  <Text variant="secondary" tone="muted">Connect and sync this agent to manage app access.</Text>
                ) : (
                  <Integrations
                    key={integrations.map((row) => row.connectionId).join(":")}
                    agentId={agentId}
                    selected={integrations.map((row) => row.connectionId)}
                    onChange={setIntegrations}
                    onError={handleError}
                  />
                )}
              </View>
            ) : null}
          </View>
        );
      })}
      {error ? (
        <Text variant="secondary" tone="destructive">
          {error}
        </Text>
      ) : null}
    </View>
  );
}

function Memories({
  memories,
  save,
}: {
  readonly memories: CustomAgentConfigBundle["memories"];
  readonly save: Save;
}) {
  const [text, setText] = useState("");
  return (
    <View className="gap-2">
      {memories.map((row) => (
        <View key={row.id} className="flex-row items-start gap-2">
          <Text variant="body" className="flex-1">
            {row.text}
          </Text>
          <Button
            label="Remove"
            variant="ghost"
            size="sm"
            onPress={() => {
              save({ section: "memories", remove: row.id });
            }}
          />
        </View>
      ))}
      <TextField
        size="compact"
        onChangeText={setText}
        placeholder="Add a fact"
        value={text}
      />
      <Button
        label="Add"
        size="sm"
        disabled={!text.trim()}
        onPress={() => {
          save({ section: "memories", text: text.trim() }, () => setText(""));
        }}
      />
    </View>
  );
}

function Skills({
  skills,
  save,
}: {
  readonly skills: CustomAgentConfigBundle["skills"];
  readonly save: Save;
}) {
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [markdown, setMarkdown] = useState("");
  return (
    <View className="gap-2">
      {skills.map((row) => (
        <View key={row.id} className="gap-1">
          <View className="flex-row items-start justify-between gap-2">
            <View className="flex-1">
              <Text variant="label">{row.title}</Text>
              <Text variant="secondary" tone="muted">
                {row.description}
              </Text>
            </View>
            <Button
              label="Remove"
              variant="ghost"
              size="sm"
              onPress={() => {
                save({ section: "skills", remove: row.id });
              }}
            />
          </View>
        </View>
      ))}
      <TextField
        size="compact"
        onChangeText={setTitle}
        placeholder="Skill title"
        value={title}
      />
      <TextField
        size="compact"
        onChangeText={setDescription}
        placeholder="Short description"
        value={description}
      />
      <TextField
        size="compact"
        multiline
        style={{ minHeight: 80 }}
        onChangeText={setMarkdown}
        placeholder="Playbook markdown"
        value={markdown}
      />
      <Button
        label="Add skill"
        size="sm"
        disabled={!title.trim() || !description.trim() || !markdown.trim()}
        onPress={() => {
          save({
            section: "skills",
            title,
            description,
            markdown,
          }, () => {
            setTitle("");
            setDescription("");
            setMarkdown("");
          });
        }}
      />
    </View>
  );
}

function Routines({
  routines,
  save,
}: {
  readonly routines: CustomAgentConfigBundle["routines"];
  readonly save: Save;
}) {
  const [name, setName] = useState("");
  const [cron, setCron] = useState("0 9 * * 1-5");
  const [prompt, setPrompt] = useState("");
  return (
    <View className="gap-2">
      {routines.map((row) => (
        <View key={row.id} className="gap-1">
          <View className="flex-row items-start justify-between gap-2">
            <View className="flex-1">
              <Text variant="label">{row.name}</Text>
              <Text variant="secondary" tone="muted">
                {row.cron}
              </Text>
            </View>
            <Button
              label="Remove"
              variant="ghost"
              size="sm"
              onPress={() => {
                save({ section: "routines", remove: row.id });
              }}
            />
          </View>
        </View>
      ))}
      <TextField
        size="compact"
        onChangeText={setName}
        placeholder="Routine name"
        value={name}
      />
      <TextField
        size="compact"
        onChangeText={setCron}
        placeholder="Cron"
        value={cron}
      />
      <TextField
        size="compact"
        multiline
        style={{ minHeight: 64 }}
        onChangeText={setPrompt}
        placeholder="Prompt"
        value={prompt}
      />
      <Button
        label="Add routine"
        size="sm"
        disabled={!name.trim() || !cron.trim() || !prompt.trim()}
        onPress={() => {
          save({
            section: "routines",
            name,
            cron,
            prompt,
          }, () => {
            setName("");
            setPrompt("");
          });
        }}
      />
    </View>
  );
}

function Integrations({
  agentId,
  selected,
  onChange,
  onError,
}: {
  readonly agentId: string;
  readonly selected: readonly AgentIntegrationId[];
  readonly onChange: (rows: CustomAgentConfigBundle["integrations"]) => void;
  readonly onError: (error: unknown) => void;
}) {
  const [local, setLocal] = useState(selected);

  return (
    <View className="gap-2">
      {AGENT_INTEGRATION_IDS.map((id) => {
        const checked = local.includes(id);
        return (
          <Pressable
            key={id}
            className="flex-row items-center gap-2"
            onPress={() => {
              setLocal((current) =>
                checked
                  ? current.filter((row) => row !== id)
                  : [...current, id],
              );
            }}
          >
            <Text variant="body">{checked ? "☑" : "☐"}</Text>
            <Text variant="body">{AGENT_INTEGRATION_LABELS[id]}</Text>
          </Pressable>
        );
      })}
      <Button
        label="Save apps"
        size="sm"
        onPress={() => {
          void setCustomAgentIntegrationsRequest(agentId, local).then(onChange).catch(onError);
        }}
      />
    </View>
  );
}
