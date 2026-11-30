import { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Pressable,
  Switch,
  View,
} from "react-native";
import { router, useFocusEffect } from "expo-router";
import { LegendList } from "@legendapp/list/react-native";
import { ClockIcon, ZapIcon } from "lucide-react-native";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useCSSVariable } from "uniwind";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Button } from "@/components/ui/button";
import { hubListContentBottom } from "@/components/ui/hub-list-padding";
import { Icon } from "@/components/ui/icon";
import { RetryBanner } from "@/components/ui/retry-banner";
import { Text } from "@/components/ui/text";
import {
  deleteAutomationRequest,
  fetchAutomations,
  updateAutomationRequest,
  type AutomationDto,
} from "@/src/automations-client";
import { useNetworkStatus } from "@/src/network-status";
import {
  queryErrorMessage,
  queryKeys,
  showQueryErrorBanner,
} from "@/src/query-client";

/**
 * Automations list body (drawer screen + home overview carousel).
 * Pass `scrollable` when this body owns the screen scroll (LegendList).
 */
export function AutomationsHubBody({
  scrollable = false,
}: {
  readonly scrollable?: boolean;
} = {}) {
  const insets = useSafeAreaInsets();
  const queryClient = useQueryClient();
  const { offline } = useNetworkStatus();
  const muted = useCSSVariable("--color-muted") as string | undefined;
  const mutedFg = useCSSVariable("--color-muted-foreground") as
    | string
    | undefined;
  const card = useCSSVariable("--color-card") as string | undefined;
  const primary = useCSSVariable("--color-primary") as string | undefined;

  const listQuery = useQuery({
    queryKey: queryKeys.automations,
    queryFn: fetchAutomations,
  });

  useFocusEffect(
    useCallback(() => {
      void listQuery.refetch();
    }, [listQuery.refetch]),
  );

  const rows = listQuery.data ?? [];
  const loading = listQuery.isPending && !listQuery.data;
  const showError = showQueryErrorBanner(offline, listQuery.error);

  const toggleMutation = useMutation({
    mutationFn: (input: { id: string; enabled: boolean }) =>
      updateAutomationRequest(input.id, { enabled: input.enabled }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.automations });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => deleteAutomationRequest(id),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.automations });
    },
  });

  const openNew = () => router.push("/automations/new");
  const openEdit = (id: string) =>
    router.push(`/automations/edit?id=${encodeURIComponent(id)}`);

  if (loading) {
    return (
      <View className="flex-1 items-center justify-center py-12">
        <ActivityIndicator color={mutedFg ?? undefined} />
      </View>
    );
  }

  if (showError) {
    return (
      <RetryBanner
        className="mx-5 mt-2"
        message={queryErrorMessage(
          listQuery.error,
          "Failed to load automations.",
        )}
        onPress={() => void listQuery.refetch()}
      />
    );
  }

  if (rows.length === 0) {
    return (
      <View className="items-center justify-center px-8 py-16">
        <View
          style={{ backgroundColor: muted ?? card }}
          className="mb-5 size-16 items-center justify-center rounded-full"
        >
          <View className="relative">
            <Icon as={ClockIcon} className="size-7 text-foreground" />
            <View className="absolute -bottom-1 -right-1 rounded-full bg-background p-0.5">
              <Icon as={ZapIcon} className="size-3.5 text-foreground" />
            </View>
          </View>
        </View>
        <Text variant="title" className="mb-2 text-center">
          Start by adding an automation
        </Text>
        <Text variant="secondary" className="mb-8 text-center">
          Schedule an automation to run any prompt and get reminded when it
          completes
        </Text>
        <Button
          label="New Automation"
          size="inline"
          variant="secondary"
          onPress={openNew}
        />
      </View>
    );
  }

  const list = (
    <LegendList
      className={scrollable ? "flex-1" : undefined}
      data={rows}
      keyExtractor={(row) => row.id}
      estimatedItemSize={88}
      recycleItems
      scrollEnabled={scrollable}
      contentContainerStyle={{
        paddingHorizontal: scrollable ? 20 : 0,
        paddingBottom: scrollable
          ? hubListContentBottom({
              withFab: false,
              extra: Math.max(insets.bottom, 24),
            })
          : 8,
      }}
      contentInsetAdjustmentBehavior={
        scrollable ? "automatic" : undefined
      }
      renderItem={({ item: row }) => (
        <AutomationRow
          row={row}
          cardColor={card ?? muted}
          trackColor={primary}
          busy={toggleMutation.isPending || deleteMutation.isPending}
          onPress={() => openEdit(row.id)}
          onToggle={(enabled) =>
            toggleMutation.mutate({ id: row.id, enabled })
          }
          onDelete={() => {
            Alert.alert(
              "Delete automation?",
              `Remove “${row.name}”? This cannot be undone.`,
              [
                { text: "Cancel", style: "cancel" },
                {
                  text: "Delete",
                  style: "destructive",
                  onPress: () => deleteMutation.mutate(row.id),
                },
              ],
            );
          }}
        />
      )}
    />
  );

  if (scrollable) return list;
  return <View>{list}</View>;
}

function AutomationRow({
  row,
  cardColor,
  trackColor,
  busy,
  onPress,
  onToggle,
  onDelete,
}: {
  readonly row: AutomationDto;
  readonly cardColor?: string;
  readonly trackColor?: string;
  readonly busy: boolean;
  readonly onPress: () => void;
  readonly onToggle: (enabled: boolean) => void;
  readonly onDelete: () => void;
}) {
  const [localEnabled, setLocalEnabled] = useState(row.enabled);
  useEffect(() => {
    setLocalEnabled(row.enabled);
  }, [row.enabled]);

  return (
    <Pressable
      accessibilityRole="button"
      onLongPress={onDelete}
      onPress={onPress}
      className="mb-3 flex-row items-center gap-3 rounded-2xl px-4 py-3.5"
      style={{ backgroundColor: cardColor }}
    >
      <View className="min-w-0 flex-1 gap-0.5">
        <Text variant="body" weight="medium" numberOfLines={1}>
          {row.name}
        </Text>
        <Text variant="caption" tone="muted" numberOfLines={1}>
          {row.triggerLabel}
        </Text>
      </View>
      <Switch
        accessibilityLabel={localEnabled ? "Disable" : "Enable"}
        disabled={busy}
        onValueChange={(enabled) => {
          setLocalEnabled(enabled);
          onToggle(enabled);
        }}
        trackColor={{ true: trackColor }}
        value={localEnabled}
      />
    </Pressable>
  );
}
