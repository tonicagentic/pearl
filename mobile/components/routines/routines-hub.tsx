import { useCallback, useMemo, useState, type ReactNode } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { router, type Href } from "expo-router";
import { useCSSVariable } from "uniwind";

import { ScreenChrome } from "@/components/navigation/screen-chrome";
import { AddComposer } from "@/components/ui/add-composer";
import { ErrorState } from "@/components/ui/error-state";
import { HubEmptyIcon, HubEmptyState } from "@/components/ui/hub-empty-state";
import { ListChecksIcon, PlusIcon } from "@/components/ui/icons";
import { LoadingCenter } from "@/components/ui/loading-center";
import { OfflineBanner } from "@/components/ui/offline-banner";
import { RetryBanner } from "@/components/ui/retry-banner";
import { SectionLabel } from "@/components/ui/section-label";
import { Text } from "@/components/ui/text";
import { addCalendarDays, LISTS_TIME_ZONE, todayInTimeZone } from "@/lib/lists/schedule";
import { upcomingRoutines } from "@/lib/routines/upcoming";
import { hubListContentBottom } from "@/components/ui/hub-list-padding";
import {
  queryErrorMessage,
  showQueryErrorBanner,
} from "@/src/query-client";
import { routineDetailHref, routineTaskHref, type RoutinesStack } from "@/src/routines-hrefs";
import { recordId, resultString, useRoutinesQuery, useRoutineWrite } from "./routines-state";

function push(href: string) {
  router.push(href as Href);
}

function dueLabel(due: string, today: string) {
  if (due === today) return "Today";
  if (due === addCalendarDays(today, 1)) return "Tomorrow";
  const [year, month, day] = due.slice(0, 10).split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day)).toLocaleDateString(undefined, {
    month: "short", day: "numeric", timeZone: "UTC",
  });
}

function HubRow({
  title,
  detail,
  onPress,
}: {
  readonly title: string;
  readonly detail?: string;
  readonly onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={detail ? `${title}, ${detail}` : title}
      onPress={onPress}
      className="min-h-14 justify-center rounded-[16px] border-border bg-card px-4 py-3 active:bg-muted"
      style={{ borderWidth: StyleSheet.hairlineWidth }}
    >
      <Text weight="medium" numberOfLines={1}>{title}</Text>
      {detail ? <Text variant="caption" tone="muted" numberOfLines={2}>{detail}</Text> : null}
    </Pressable>
  );
}

export function RoutinesHub({
  leading = "back",
  onBack,
  stack = "drawer",
}: {
  readonly leading?: "drawer" | "back";
  readonly onBack?: () => void;
  readonly stack?: RoutinesStack;
}) {
  const { query, offline } = useRoutinesQuery();
  const write = useRoutineWrite();
  const [composer, setComposer] = useState<"area" | "template" | null>(null);
  const [title, setTitle] = useState("");
  const backgroundColor = useCSSVariable("--color-background") as string | undefined;
  const data = query.data;
  const today = todayInTimeZone(LISTS_TIME_ZONE);
  const upcoming = useMemo(() => {
    const occurrences = upcomingRoutines(
      (data?.areas ?? []).flatMap((area) => area.routines.map((routine) => ({
        id: routine.id,
        name: routine.name,
        areaId: area.id,
        areaName: area.name,
        cadence: routine.cadence,
        weekday: routine.weekday,
        monthDay: routine.monthDay,
        month: routine.month,
        openIssueId: routine.openIssueId,
        openIssueDue: routine.openIssueDue,
      }))),
      today,
    );
    const seen = new Set<string>();
    return occurrences.filter((item) => {
      if (seen.has(item.routineId)) return false;
      seen.add(item.routineId);
      return true;
    });
  }, [data?.areas, today]);
  const showAreaName = (data?.areas.length ?? 0) > 1;

  const openComposer = useCallback((kind: "area" | "template") => {
    setTitle("");
    setComposer(kind);
  }, []);
  const submit = useCallback(() => {
    const name = title.trim();
    if (!name || !composer || write.busy) return;
    const isArea = composer === "area";
    void write.run(
      isArea ? { op: "create-area", name } : { op: "save-template", name, items: [] },
      composer,
    ).then((saved) => {
      if (!saved) return;
      setComposer(null);
      setTitle("");
      if (saved.queued) return;
      const id = isArea ? recordId(saved.result.area) : resultString(saved.result, "id");
      if (id) push(routineDetailHref(stack, id));
    });
  }, [composer, stack, title, write]);

  let body: ReactNode;
  if (offline && data == null && !query.isFetching) {
    body = <ErrorState variant="offline" compact className="mt-2" />;
  } else if (data == null && query.isPending) {
    body = <LoadingCenter />;
  } else if (data == null) {
    body = (
      <ErrorState
        title="Could not load routines"
        message={queryErrorMessage(query.error, "We couldn't load this right now.")}
        onRetry={() => void query.refetch()}
        retrying={query.isRefetching}
      />
    );
  } else if (data.areas.length === 0 && data.templates.length === 0) {
    body = (
      <HubEmptyState
        graphic={<HubEmptyIcon icon={ListChecksIcon} />}
        title="Make recurring work lighter"
        description="Group routines into areas. Pearl creates a task when each routine is due."
        action={{ label: "Add an area", onPress: () => openComposer("area") }}
        secondaryAction={{ label: "Create a template", onPress: () => openComposer("template") }}
      />
    );
  } else {
    body = (
      <ScrollView
        className="flex-1"
        contentInsetAdjustmentBehavior="automatic"
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{
          paddingHorizontal: 20,
          paddingTop: 8,
          paddingBottom: hubListContentBottom({ withFab: false }),
          gap: 24,
        }}
      >
        <OfflineBanner compact className="px-0" />
        {showQueryErrorBanner(offline, query.error) ? (
          <RetryBanner message={queryErrorMessage(query.error, "Could not refresh routines.")} onPress={() => void query.refetch()} />
        ) : null}
        {data.areas.length > 0 ? (
          <View className="gap-2">
            <SectionLabel>Upcoming</SectionLabel>
            {upcoming.length === 0 ? (
              <View className="rounded-[16px] bg-muted px-4 py-4">
                <Text variant="secondary" tone="muted">Nothing due in the next 30 days.</Text>
              </View>
            ) : upcoming.map((item) => {
              const details = [
                showAreaName ? item.areaName : null,
                dueLabel(item.due, today),
                item.openIssueId ? "Task ready" : null,
              ].filter(Boolean).join(" · ");
              return (
                <HubRow
                  key={item.id}
                  title={item.routineName}
                  detail={details}
                  onPress={() => push(item.openIssueId ? routineTaskHref(stack, item.openIssueId) : routineDetailHref(stack, item.areaId))}
                />
              );
            })}
          </View>
        ) : null}
        <View className="gap-2">
          <SectionLabel>Areas</SectionLabel>
          {data.areas.map((area) => (
            <HubRow
              key={area.id}
              title={area.name}
              detail={`${area.routines.length} routine${area.routines.length === 1 ? "" : "s"}${area.routines[0] ? ` · ${area.routines.slice(0, 2).map((routine) => routine.name).join(", ")}` : ""}`}
              onPress={() => push(routineDetailHref(stack, area.id))}
            />
          ))}
          <HubRow title="Add area" onPress={() => openComposer("area")} />
        </View>
        <View className="gap-2">
          <SectionLabel>Templates</SectionLabel>
          {data.templates.map((template) => (
            <HubRow
              key={template.id}
              title={template.name}
              detail={`${template.items.length} checklist step${template.items.length === 1 ? "" : "s"}`}
              onPress={() => push(routineDetailHref(stack, template.id))}
            />
          ))}
          <HubRow title="Create template" detail="Name it before adding checklist steps" onPress={() => openComposer("template")} />
        </View>
      </ScrollView>
    );
  }

  return (
    <ScreenChrome
      title="Routines"
      leading={leading}
      onBack={onBack}
      actions={[{ label: "New area", systemImage: "plus", icon: PlusIcon, onPress: () => openComposer("area") }]}
    >
      <View style={{ flex: 1, backgroundColor }}>
        {write.error || write.notice ? (
          <View className="px-5 pt-2">
            {write.error ? (
              <Text accessibilityRole="alert" variant="caption" tone="destructive">
                {write.error}
              </Text>
            ) : null}
            {write.notice ? (
              <Text accessibilityRole="alert" variant="caption" tone="muted">
                {write.notice}
              </Text>
            ) : null}
          </View>
        ) : null}
        {body}
      </View>
      <AddComposer
        open={composer !== null}
        onClose={() => setComposer(null)}
        onSubmit={submit}
        canSubmit={title.trim().length > 0 && !write.busy}
        busy={write.pending === composer}
        sheetTitle={composer === "template" ? "New template" : "New area"}
        submitLabel={composer === "template" ? "Create template" : "Add area"}
        title={title}
        onChangeTitle={setTitle}
        titlePlaceholder={composer === "template" ? "Moving checklist" : "Home"}
        titleAccessibilityLabel={composer === "template" ? "Template name" : "Area name"}
        titleMaxLength={120}
        error={write.error}
      />
    </ScreenChrome>
  );
}
