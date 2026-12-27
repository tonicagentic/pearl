import { memo, useCallback, type ReactNode } from "react";
import {
  ActivityIndicator,
  Platform,
  Pressable,
  Switch,
  View,
} from "react-native";
import { LegendList } from "@legendapp/list/react-native";
import { ZapIcon } from "@/components/ui/icons";
import { useCSSVariable } from "uniwind";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { AutomationsListIOS } from "@/components/automations/automations-list";
import { useAutomationsHubList } from "@/components/automations/use-automations-hub-list";
import { homeTabBarHeight } from "@/components/home/home-tab-bar-layout";
import { EmptyState } from "@/components/ui/empty-state";
import { hubListContentBottom } from "@/components/ui/hub-list-padding";
import { OfflineBanner } from "@/components/ui/offline-banner";
import { RetryBanner } from "@/components/ui/retry-banner";
import { SwipeToDeleteRow } from "@/components/ui/swipe-to-delete-row";
import { Text } from "@/components/ui/text";
import { formatQuietCheck } from "../../../lib/automations/schedule";
import type { AutomationDto } from "@/src/automations-client";
import {
  queryErrorMessage,
} from "@/src/query-client";
import { useStableHeaderHeight } from "@/src/use-stable-header-height";

/**
 * Scheduled Jobs list body (drawer screen + home-stack push from Jobs).
 * Pass `scrollable` when this body owns the screen scroll (LegendList).
 */
export function AutomationsHubBody({
  scrollable = false,
}: {
  readonly scrollable?: boolean;
} = {}) {
  const insets = useSafeAreaInsets();
  const {
    busyId,
    handleDelete,
    listQuery,
    loading,
    openEdit,
    openNew,
    pending,
    refetch,
    rows,
    showError,
    showOfflineEmpty,
    toggleRow,
  } = useAutomationsHubList();

  const mutedFg = useCSSVariable("--color-muted-foreground") as
    | string
    | undefined;
  const primary = useCSSVariable("--color-primary") as string | undefined;

  const contentBottomInset = scrollable
    ? hubListContentBottom({
        withFab: false,
        extra: Math.max(insets.bottom, 24),
      })
    : 8;

  const useIosNativeList = Platform.OS === "ios" && scrollable;

  const renderAutomationItem = useCallback(
    ({ item: row }: { item: AutomationDto }) => {
      const rowNode = (
        <AutomationRow
          row={row}
          trackColor={primary}
          busy={busyId === row.id}
          onPress={() => openEdit(row.id)}
          onToggle={(enabled) => toggleRow(row, enabled)}
        />
      );

      if (Platform.OS === "android") {
        return (
          <SwipeToDeleteRow
            disabled={busyId === row.id}
            onDelete={() => handleDelete(row)}
          >
            {rowNode}
          </SwipeToDeleteRow>
        );
      }

      return rowNode;
    },
    [busyId, handleDelete, openEdit, primary, toggleRow],
  );

  const syncHint = pending ? (
    <Text variant="secondary" tone="muted" className="pb-3">
      Schedule changes pending sync. Existing schedules may still run on the server.
    </Text>
  ) : null;

  if (loading && !showOfflineEmpty) {
    return (
      <StateFrame scrollable={scrollable}>
        <View className="flex-1 items-center justify-center py-12">
          <ActivityIndicator color={mutedFg ?? undefined} />
        </View>
      </StateFrame>
    );
  }

  if (showError && rows.length === 0 && !pending) {
    return (
      <StateFrame scrollable={scrollable}>
        <OfflineBanner compact className={scrollable ? undefined : "px-0"} />
        <RetryBanner
          className={scrollable ? "mx-5 mt-2" : "mt-2"}
          message={queryErrorMessage(
            listQuery.error,
            "Failed to load scheduled jobs.",
          )}
          onPress={() => void listQuery.refetch()}
        />
      </StateFrame>
    );
  }

  if (rows.length === 0) {
    return (
      <StateFrame scrollable={scrollable}>
        <OfflineBanner compact className={scrollable ? undefined : "px-0"} />
        {syncHint}
        <EmptyState
          icon={ZapIcon}
          title={showOfflineEmpty ? "No saved schedules" : "No scheduled jobs"}
          description="Choose a prompt and when Pearl should run it."
          action={{ label: "New scheduled job", onPress: openNew }}
          variant="hub"
        />
      </StateFrame>
    );
  }

  if (useIosNativeList) {
    return (
      <AutomationsListIOS
        rows={rows}
        busyId={busyId}
        pending={pending}
        showError={showError}
        contentBottomInset={contentBottomInset}
        onOpenEdit={openEdit}
        onToggle={toggleRow}
        onDelete={handleDelete}
        onRetry={() => void refetch()}
      />
    );
  }

  const list = (
    <LegendList
      className={scrollable ? "flex-1" : undefined}
      data={rows}
      keyExtractor={(row) => row.id}
      estimatedItemSize={64}
      recycleItems
      scrollEnabled={scrollable}
      ListHeaderComponent={
        <>
          {syncHint}
          {showError ? (
            <RetryBanner
              message="Couldn't refresh scheduled jobs."
              onPress={() => void refetch()}
            />
          ) : (
            <OfflineBanner compact className="px-0 pb-3" />
          )}
        </>
      }
      contentContainerStyle={{
        paddingHorizontal: scrollable ? 20 : 0,
        paddingBottom: contentBottomInset,
      }}
      contentInsetAdjustmentBehavior={
        scrollable ? "automatic" : undefined
      }
      renderItem={renderAutomationItem}
    />
  );

  if (scrollable) return list;
  return <View>{list}</View>;
}

/**
 * Loading, error, and empty states don't scroll under the iOS navigation bar
 * like the list does, so keep them clear of the header and tab bar.
 */
function StateFrame({
  scrollable,
  children,
}: {
  readonly scrollable: boolean;
  readonly children: ReactNode;
}) {
  if (!scrollable) return <View>{children}</View>;
  return <ScreenStateFrame>{children}</ScreenStateFrame>;
}

function ScreenStateFrame({ children }: { readonly children: ReactNode }) {
  const headerHeight = useStableHeaderHeight();
  const { bottom } = useSafeAreaInsets();
  return (
    <View
      style={{
        flex: 1,
        paddingTop: headerHeight,
        paddingBottom: homeTabBarHeight(bottom),
      }}
    >
      {children}
    </View>
  );
}

const AutomationRow = memo(function AutomationRow({
  row,
  trackColor,
  busy,
  onPress,
  onToggle,
}: {
  readonly row: AutomationDto;
  readonly trackColor?: string;
  readonly busy: boolean;
  readonly onPress: () => void;
  readonly onToggle: (enabled: boolean) => void;
}) {
  return (
    <View className="min-h-16 flex-row items-center gap-3 border-b border-border/50">
      <Pressable
        accessibilityRole="button"
        onPress={onPress}
        className="min-h-11 min-w-0 flex-1 justify-center gap-0.5 py-3 active:opacity-70"
      >
        <Text variant="body" weight="medium" numberOfLines={1}>
          {row.name}
        </Text>
        <Text variant="caption" tone="muted" numberOfLines={2}>
          {row.scheduleSummary}
        </Text>
        {row.lastQuietCheckAt ? (
          <Text variant="caption" tone="muted">
            {formatQuietCheck(row.lastQuietCheckAt)}
          </Text>
        ) : null}
      </Pressable>
      <Switch
        accessibilityLabel={row.name}
        hitSlop={7}
        disabled={busy}
        onValueChange={onToggle}
        trackColor={{ true: trackColor }}
        value={row.enabled}
      />
    </View>
  );
});