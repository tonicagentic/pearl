import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";

import {
  SettingsButton,
  SettingsField,
  SettingsForm,
  SettingsFormText,
  SettingsLabeledValue,
  SettingsSection,
  SettingsSecureField,
} from "@/components/ui/settings-form";
import {
  createConnectedAgent,
  deleteConnectedAgent,
  listConnectedAgents,
  type ConnectedAgentSummary,
} from "@/src/connected-agents-client";
import { queryErrorMessage, queryKeys } from "@/src/query-client";
import { setConnectedAgentsCache } from "@/src/remote-agent-selection";

/** Settings → Connected agents: link private eve deployments. */
export function ConnectedAgentsScreen() {
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: queryKeys.connectedAgents,
    queryFn: async () => {
      const data = await listConnectedAgents();
      setConnectedAgentsCache(data.agents);
      return data;
    },
  });
  const agents: ConnectedAgentSummary[] = query.data?.agents ?? [];
  const available = query.data?.available ?? true;
  const loading = query.isFetching;
  const [label, setLabel] = useState("");
  const [url, setUrl] = useState("");
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const error =
    actionError ??
    (query.error ? queryErrorMessage(query.error, "Could not load agents.") : null);

  const setAgents = (next: ConnectedAgentSummary[]) => {
    queryClient.setQueryData(queryKeys.connectedAgents, {
      agents: next,
      available,
    });
  };

  const load = () => {
    setActionError(null);
    return query.refetch();
  };

  const connect = async () => {
    setBusy(true);
    setActionError(null);
    try {
      const data = await createConnectedAgent({ label, url, token });
      setAgents(data.agents);
      setConnectedAgentsCache(data.agents);
      setLabel("");
      setUrl("");
      setToken("");
    } catch (cause) {
      setActionError(
        cause instanceof Error ? cause.message : "Could not connect agent.",
      );
    } finally {
      setBusy(false);
    }
  };

  const remove = async (agentId: string) => {
    setBusy(true);
    setActionError(null);
    try {
      const next = await deleteConnectedAgent(agentId);
      setAgents(next);
      setConnectedAgentsCache(next);
    } catch (cause) {
      setActionError(
        cause instanceof Error ? cause.message : "Could not remove agent.",
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <SettingsForm
      footer={
        <SettingsFormText tone="secondary">
          Pearl calls these as remote agents. Keep private agent code in its own
          repo. Use an https URL and a bearer the private eve channel accepts.
        </SettingsFormText>
      }
    >
      {!available ? (
        <SettingsFormText tone="destructive">
          Connected agents need USER_SECRETS_KEY on this deployment.
        </SettingsFormText>
      ) : null}

      {error ? (
        <SettingsFormText tone="destructive">{error}</SettingsFormText>
      ) : null}

      <SettingsSection title="Add agent">
        <SettingsField
          label="Name"
          onChangeText={setLabel}
          placeholder="Finance agent"
          value={label}
        />
        <SettingsField
          label="Agent URL"
          onChangeText={setUrl}
          placeholder="https://my-agent.vercel.app"
          value={url}
        />
        <SettingsSecureField
          label="Bearer token"
          onChangeText={setToken}
          placeholder="Token for the private agent"
          value={token}
        />
        <SettingsButton
          disabled={
            busy ||
            !available ||
            !label.trim() ||
            !url.trim() ||
            !token.trim()
          }
          label={busy ? "Connecting…" : "Connect"}
          onPress={() => void connect()}
        />
      </SettingsSection>

      <SettingsSection
        title="Your agents"
        footer={
          loading ? (
            <SettingsFormText tone="secondary">Loading…</SettingsFormText>
          ) : agents.length === 0 ? (
            <SettingsFormText tone="secondary">
              No connected agents yet.
            </SettingsFormText>
          ) : undefined
        }
      >
        {agents.map((agent) => (
          <SettingsLabeledValue
            key={`${agent.id}-label`}
            label={agent.label}
            value={agent.url}
          />
        ))}
        {agents.map((agent) => (
          <SettingsButton
            key={`${agent.id}-remove`}
            disabled={busy}
            destructive
            label={`Remove ${agent.label}`}
            onPress={() => void remove(agent.id)}
          />
        ))}
        <SettingsButton
          disabled={loading || busy}
          label={loading ? "Loading…" : "Refresh"}
          onPress={() => void load()}
        />
      </SettingsSection>
    </SettingsForm>
  );
}
