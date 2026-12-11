import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Pressable, View } from "react-native";
import { router } from "expo-router";

import { PlatformSheet } from "@/components/ui/platform-sheet";
import { Text } from "@/components/ui/text";
import {
  getConnections,
  type ConnectionStatus,
} from "@/src/connections-client";
import {
  AGENT_INTEGRATION_LABELS,
  type AgentIntegrationId,
} from "../../../lib/custom-agents/integrations";
import {
  builtinSpecialistBySlug,
  type BuiltinSpecialistConnection,
} from "../../../lib/builtin-specialists/catalog";

function statusLabel(status: ConnectionStatus["status"] | undefined): string {
  switch (status) {
    case "connected":
      return "Connected";
    case "not-connected":
    case "available":
      return "Not connected";
    case "unavailable":
      return "Unavailable";
    default:
      return "Unknown";
  }
}

/**
 * What a built-in specialist does + which accounts it needs or can use.
 * Not a free-form instructions editor (that stays on custom agents).
 */
export function SpecialistSettingsSheet({
  open,
  slug,
  onClose,
}: {
  readonly open: boolean;
  readonly slug: string;
  readonly onClose: () => void;
}) {
  const specialist = builtinSpecialistBySlug(slug);
  const [connections, setConnections] = useState<
    readonly ConnectionStatus[] | null
  >(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setConnections(await getConnections());
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Could not load connections.",
      );
      setConnections([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!open || !specialist) return;
    void reload();
  }, [open, specialist, reload]);

  const statusById = new Map(
    (connections ?? []).map((row) => [row.id, row] as const),
  );

  const openConnection = (connection: BuiltinSpecialistConnection) => {
    onClose();
    router.push(`/settings/plugins/${connection.id}`);
  };

  return (
    <PlatformSheet
      open={open}
      onClose={onClose}
      title={specialist?.label ?? "Specialist"}
      snapPoints={["full"]}
    >
      <View className="gap-5 pb-4">
        {error ? (
          <Text variant="secondary" tone="destructive">
            {error}
          </Text>
        ) : null}

        {!specialist ? (
          <Text variant="body" tone="muted">
            Unknown specialist.
          </Text>
        ) : (
          <>
            <View className="gap-1.5">
              <Text variant="label" weight="semibold">
                What it does
              </Text>
              <Text variant="body" tone="muted">
                {specialist.about}
              </Text>
            </View>

            <View className="gap-2">
              <Text variant="label" weight="semibold">
                Connections
              </Text>
              {specialist.connectionsNote ? (
                <Text variant="secondary" tone="muted">
                  {specialist.connectionsNote}
                </Text>
              ) : null}

              {loading && !connections ? (
                <ActivityIndicator className="mt-2" />
              ) : specialist.connections.length === 0 ? null : (
                specialist.connections.map((row) => {
                  const status = statusById.get(row.id);
                  const connected = status?.status === "connected";
                  return (
                    <Pressable
                      key={row.id}
                      accessibilityRole="button"
                      className="gap-1 rounded-xl border border-border bg-card px-3 py-3 active:opacity-80"
                      onPress={() => openConnection(row)}
                    >
                      <View className="flex-row items-center justify-between gap-2">
                        <Text variant="label" weight="semibold">
                          {AGENT_INTEGRATION_LABELS[row.id as AgentIntegrationId]}
                        </Text>
                        <Text
                          variant="caption"
                          tone={connected ? "default" : "muted"}
                        >
                          {statusLabel(status?.status)}
                        </Text>
                      </View>
                      <Text variant="secondary" tone="muted">
                        {row.role === "required" ? "Needed · " : "Optional · "}
                        {row.why}
                      </Text>
                      {status?.accountLabel ? (
                        <Text variant="caption" tone="muted">
                          {status.accountLabel}
                        </Text>
                      ) : null}
                      <Text variant="caption" weight="medium">
                        {connected ? "Manage in Settings" : "Connect in Settings"}
                      </Text>
                    </Pressable>
                  );
                })
              )}
            </View>
          </>
        )}
      </View>
    </PlatformSheet>
  );
}
