import { useCallback, useMemo, useState, type ReactNode } from "react";
import { Alert, Pressable, ScrollView, View } from "react-native";
import { router, useFocusEffect, type Href } from "expo-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ListChecksIcon, PlusIcon } from "@/components/ui/icons";
import { useCSSVariable } from "uniwind";

import { ScreenChrome } from "@/components/navigation/screen-chrome";
import { AddComposer } from "@/components/ui/add-composer";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/error-state";
import { hubListContentBottom } from "@/components/ui/hub-list-padding";
import { LoadingCenter } from "@/components/ui/loading-center";
import { OfflineBanner } from "@/components/ui/offline-banner";
import { RetryBanner } from "@/components/ui/retry-banner";
import { PillChip } from "@/components/ui/pill-chip";
import { Section } from "@/components/ui/section";
import { SettingsButton } from "@/components/ui/settings-form";
import { SettingsRow } from "@/components/ui/settings-row";
import { Text } from "@/components/ui/text";
import { TextField } from "@/components/ui/text-field";
import {
  addCalendarDays,
  formatScheduleSummary,
  LISTS_TIME_ZONE,
  todayInTimeZone,
} from "@/lib/lists/schedule";
import { upcomingResponsibilities } from "@/lib/responsibilities/upcoming";
import { useNetworkStatus } from "@/src/network-status";
import { saveResponsibilities } from "@/src/offline/responsibilities";
import {
  DOMAIN_LIST_STALE_MS,
  queryErrorMessage,
  queryKeys,
  showQueryErrorBanner,
} from "@/src/query-client";
import {
  responsibilityDetailHref,
  responsibilityTaskHref,
  type ResponsibilityStack,
} from "@/src/responsibilities-hrefs";
import {
  fetchResponsibilities,
  type ChecklistItemDto,
  type RoutineDto,
  type TemplateDto,
} from "@/src/responsibilities-client";

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];
const CADENCE_ITEMS = [
  { value: "daily", label: "Daily" },
  { value: "weekly", label: "Weekly" },
  { value: "monthly", label: "Monthly" },
  { value: "quarterly", label: "Every 3 months" },
  { value: "yearly", label: "Yearly" },
] as const;
const WEEKDAY_ITEMS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map(
  (label, index) => ({
    value: String(index),
    label,
    accessibilityLabel: WEEKDAYS[index],
  }),
);
const MONTH_ITEMS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"].map(
  (label, index) => ({
    value: String(index + 1),
    label,
    accessibilityLabel: MONTHS[index],
  }),
);
const LEAD_ITEMS = [
  { value: "0", label: "On the day" },
  { value: "1", label: "1 day early" },
  { value: "3", label: "3 days early" },
  { value: "7", label: "1 week early" },
  { value: "14", label: "2 weeks early" },
  { value: "custom", label: "Other" },
] as const;

type Cadence = (typeof CADENCE_ITEMS)[number]["value"];

type SaveOutcome =
  | { readonly queued: true }
  | { readonly queued: false; readonly result: Record<string, unknown> };

type RunSave = (
  body: Record<string, unknown>,
  key?: string,
) => Promise<SaveOutcome | null>;

function pushHref(href: string) {
  router.push(href as Href);
}

function dueLabel(due: string, today: string): string {
  if (due === today) return "Today";
  if (due === addCalendarDays(today, 1)) return "Tomorrow";
  return when(due) ?? due;
}

function when(iso: string | null): string | null {
  if (!iso) return null;
  const day = iso.slice(0, 10);
  const [year, month, date] = day.split("-").map(Number);
  if (!year || !month || !date) return day;
  return new Date(Date.UTC(year, month - 1, date)).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
}

function cadenceOf(value: string | null | undefined): Cadence {
  return CADENCE_ITEMS.some((item) => item.value === value)
    ? (value as Cadence)
    : "monthly";
}

function wholeNumber(value: string): number | null {
  if (!/^\d+$/.test(value.trim())) return null;
  return Number(value);
}

function recordId(value: unknown): string | null {
  if (!value || typeof value !== "object" || !("id" in value)) return null;
  const id = (value as { id: unknown }).id;
  return typeof id === "string" && id.length > 0 ? id : null;
}

function stringField(result: Record<string, unknown>, key: string): string | null {
  const value = result[key];
  return typeof value === "string" && value.length > 0 ? value : null;
}

function routineDetail(routines: readonly RoutineDto[]): string {
  if (routines.length === 0) return "No routines";
  const joined = routines.map((routine) => routine.name).join(", ");
  return joined.length > 48 ? `${joined.slice(0, 45)}…` : joined;
}

function stepDetail(count: number): string {
  if (count === 0) return "No steps";
  if (count === 1) return "1 step";
  return `${count} steps`;
}

function checklistPayload(
  lines: string,
  existing: readonly ChecklistItemDto[],
) {
  return lines
    .split("\n")
    .map((title) => title.trim())
    .filter(Boolean)
    .map((title) => {
      const match = existing.find((item) => item.title === title);
      return match ? { id: match.id, title } : { title };
    });
}

function lastDoneLine(routine: RoutineDto): string {
  if (!routine.lastDoneAt) return "Nothing recorded yet";
  const day = when(routine.lastDoneAt);
  const note = routine.lastDoneNote ? ` · ${routine.lastDoneNote}` : "";
  return `Last done ${day ?? ""}${note}`;
}

function nextLine(routine: RoutineDto): string | null {
  const due = when(routine.openIssueDue ?? routine.nextDue);
  if (!due) return null;
  const target = routine.targetCount ? ` · target ${routine.targetCount}` : "";
  return routine.openIssueId
    ? `Open in Tasks · due ${due}${target}`
    : `Next ${due}${target}`;
}

function useResponsibilitiesQuery() {
  const { offline } = useNetworkStatus();
  const query = useQuery({
    queryKey: queryKeys.responsibilities,
    queryFn: ({ signal }) => fetchResponsibilities(signal),
    staleTime: DOMAIN_LIST_STALE_MS,
  });
  const { isStale, refetch } = query;
  useFocusEffect(
    useCallback(() => {
      if (isStale && !offline) {
        void refetch({ cancelRefetch: false });
      }
    }, [isStale, offline, refetch]),
  );
  return { query, offline };
}

function useResponsibilityWrite() {
  const client = useQueryClient();
  const { offline } = useNetworkStatus();
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<string | null>(null);

  const run = useCallback<RunSave>(
    async (body, key = "save") => {
      setError(null);
      setPending(key);
      try {
        return await saveResponsibilities(client, body, offline);
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : "Could not save.");
        return null;
      } finally {
        setPending((current) => (current === key ? null : current));
      }
    },
    [client, offline],
  );

  return { error, pending, busy: pending !== null, run };
}

function listBottom() {
  return hubListContentBottom({ withFab: false });
}

export function ResponsibilitiesScreen({
  leading = "drawer",
  onBack,
  stack = "drawer",
}: {
  readonly leading?: "drawer" | "back";
  readonly onBack?: () => void;
  readonly stack?: ResponsibilityStack;
} = {}) {
  const { query, offline } = useResponsibilitiesQuery();
  const { error, pending, busy, run } = useResponsibilityWrite();
  const [composerOpen, setComposerOpen] = useState(false);
  const [areaName, setAreaName] = useState("");
  const backgroundColor = useCSSVariable("--color-background") as
    | string
    | undefined;
  const data = query.data;
  const today = todayInTimeZone(LISTS_TIME_ZONE);
  const upcoming = useMemo(
    () =>
      upcomingResponsibilities(
        (data?.areas ?? []).flatMap((area) =>
          area.routines.map((routine) => ({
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
          })),
        ),
        today,
      ),
    [data?.areas, today],
  );
  const showAreaName = (data?.areas.length ?? 0) > 1;
  const showError = showQueryErrorBanner(offline, query.error);
  const showOfflineEmpty = offline && data == null && !query.isFetching;

  const openComposer = useCallback(() => setComposerOpen(true), []);

  const createArea = useCallback(() => {
    const trimmed = areaName.trim();
    if (!trimmed || busy) return;
    void run({ op: "create-area", name: trimmed }, "area").then((saved) => {
      if (!saved) return;
      setAreaName("");
      setComposerOpen(false);
      const id = saved.queued ? null : recordId(saved.result.area);
      if (id) pushHref(responsibilityDetailHref(stack, id));
    });
  }, [areaName, busy, run, stack]);

  const createTemplate = useCallback(() => {
    if (busy) return;
    void run(
      { op: "save-template", name: "Untitled list", items: [] },
      "template",
    ).then((saved) => {
      if (!saved || saved.queued) return;
      const id = stringField(saved.result, "id");
      if (id) pushHref(responsibilityDetailHref(stack, id));
    });
  }, [busy, run, stack]);

  const banner = showError ? (
    <RetryBanner
      message={queryErrorMessage(query.error, "Could not load responsibilities.")}
      onPress={() => void query.refetch()}
    />
  ) : null;

  let body: ReactNode;
  if (showOfflineEmpty) {
    body = <ErrorState variant="offline" compact className="mt-2" />;
  } else if (data == null && query.isPending) {
    body = (
      <View className="flex-1">
        <OfflineBanner compact />
        {banner}
        <LoadingCenter />
      </View>
    );
  } else if (data == null) {
    body = (
      <ErrorState
        title="Could not load responsibilities"
        message={queryErrorMessage(query.error, "We couldn't load this right now.")}
        onRetry={() => void query.refetch()}
        retrying={query.isRefetching}
      />
    );
  } else {
    body = (
      <ScrollView
        className="flex-1"
        contentContainerClassName="gap-6 px-5"
        contentContainerStyle={{ paddingTop: 8, paddingBottom: listBottom() }}
        contentInsetAdjustmentBehavior="automatic"
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <OfflineBanner compact className="px-0" />
        {banner}
        {error && !composerOpen ? (
          <Text variant="caption" tone="destructive">
            {error}
          </Text>
        ) : null}
        {data.areas.length > 0 ? (
          <Section title="Next 30 days">
            {upcoming.length === 0 ? (
              <SettingsRow label="Nothing due in the next 30 days" />
            ) : (
              upcoming.map((item, index) => (
                <SettingsRow
                  key={item.id}
                  label={item.routineName}
                  detail={
                    showAreaName
                      ? `${item.areaName} · ${dueLabel(item.due, today)}`
                      : dueLabel(item.due, today)
                  }
                  accessibilityLabel={`${item.routineName}, ${item.areaName}, ${dueLabel(item.due, today)}`}
                  showSeparator={index < upcoming.length - 1}
                  onPress={() =>
                    pushHref(
                      item.openIssueId
                        ? responsibilityTaskHref(stack, item.openIssueId)
                        : responsibilityDetailHref(stack, item.areaId),
                    )
                  }
                />
              ))
            )}
          </Section>
        ) : null}
        {data.areas.length === 0 ? (
          <EmptyState
            icon={ListChecksIcon}
            title="No areas yet"
            description="Add an area you want to stop carrying in your head."
            action={{ label: "Add an area", onPress: openComposer }}
          />
        ) : (
          <Section title="Areas">
            {data.areas.map((area, index) => (
              <SettingsRow
                key={area.id}
                label={area.name}
                detail={routineDetail(area.routines)}
                showSeparator={index < data.areas.length - 1}
                onPress={() => pushHref(responsibilityDetailHref(stack, area.id))}
              />
            ))}
          </Section>
        )}
        <Section title="Templates">
          {data.templates.map((template) => (
            <SettingsRow
              key={template.id}
              label={template.name}
              detail={stepDetail(template.items.length)}
              showSeparator
              onPress={() => pushHref(responsibilityDetailHref(stack, template.id))}
            />
          ))}
          <SettingsRow
            label={pending === "template" ? "Creating…" : "New template"}
            onPress={createTemplate}
          />
        </Section>
      </ScrollView>
    );
  }

  return (
    <ScreenChrome
      title="Responsibilities"
      leading={leading}
      onBack={onBack}
      actions={[
        {
          label: "New area",
          systemImage: "plus",
          icon: PlusIcon,
          onPress: openComposer,
        },
      ]}
    >
      <View style={{ flex: 1, backgroundColor }}>{body}</View>
      <AddComposer
        open={composerOpen}
        onClose={() => setComposerOpen(false)}
        onSubmit={createArea}
        canSubmit={areaName.trim().length > 0 && !busy}
        busy={pending === "area"}
        sheetTitle="New area"
        submitLabel="Add area"
        title={areaName}
        onChangeTitle={setAreaName}
        titlePlaceholder="Apartment"
        titleAccessibilityLabel="Area name"
        titleMaxLength={80}
        error={composerOpen ? error : null}
      />
    </ScreenChrome>
  );
}

export function ResponsibilityDetailScreen({
  id,
  stack,
}: {
  readonly id: string;
  readonly stack: ResponsibilityStack;
}) {
  const { query, offline } = useResponsibilitiesQuery();
  const write = useResponsibilityWrite();
  const backgroundColor = useCSSVariable("--color-background") as
    | string
    | undefined;
  const data = query.data;
  const area = data?.areas.find((row) => row.id === id) ?? null;
  const template = area ? null : (data?.templates.find((row) => row.id === id) ?? null);
  const title = area?.name ?? template?.name ?? "Responsibilities";
  const showError = showQueryErrorBanner(offline, query.error);

  let body: ReactNode;
  if (data == null && query.isPending) {
    body = (
      <View className="flex-1">
        <OfflineBanner compact />
        <LoadingCenter />
      </View>
    );
  } else if (data == null && offline) {
    body = <ErrorState variant="offline" />;
  } else if (data == null) {
    body = (
      <ErrorState
        message={queryErrorMessage(query.error, "We couldn't load this right now.")}
        onRetry={() => void query.refetch()}
        retrying={query.isRefetching}
      />
    );
  } else if (!area && !template) {
    body = (
      <ErrorState
        variant="not-found"
        title="That one is no longer here"
        message="It may have been removed."
        onBack={() => router.back()}
      />
    );
  } else {
    body = (
      <ScrollView
        className="flex-1"
        contentContainerClassName="gap-4 px-5"
        contentContainerStyle={{ paddingTop: 8, paddingBottom: listBottom() }}
        contentInsetAdjustmentBehavior="automatic"
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <OfflineBanner compact className="px-0" />
        {showError ? (
          <RetryBanner
            message={queryErrorMessage(query.error, "Could not refresh.")}
            onPress={() => void query.refetch()}
          />
        ) : null}
        {write.error ? (
          <Text variant="caption" tone="destructive">
            {write.error}
          </Text>
        ) : null}
        {area ? (
          <AreaBody areaId={area.id} routines={area.routines} stack={stack} write={write} />
        ) : template ? (
          <TemplateBody template={template} stack={stack} write={write} />
        ) : null}
      </ScrollView>
    );
  }

  return (
    <ScreenChrome title={title} leading="back">
      <View style={{ flex: 1, backgroundColor }}>{body}</View>
    </ScreenChrome>
  );
}

function AreaBody({
  areaId,
  routines,
  stack,
  write,
}: {
  readonly areaId: string;
  readonly routines: readonly RoutineDto[];
  readonly stack: ResponsibilityStack;
  readonly write: ReturnType<typeof useResponsibilityWrite>;
}) {
  const [adding, setAdding] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const { busy, pending, run } = write;

  const confirmRemove = useCallback(() => {
    Alert.alert(
      "Remove area?",
      "Routines in this area are deleted. Tasks you already opened stay.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Remove",
          style: "destructive",
          onPress: () => {
            void run({ op: "untrack-area", id: areaId }, "untrack").then((saved) => {
              if (saved) router.back();
            });
          },
        },
      ],
    );
  }, [areaId, run]);

  return (
    <View className="gap-4">
      {routines.length === 0 && !adding ? (
        <Text variant="secondary" tone="muted">
          No routines yet. Add one and it becomes a task when it is due.
        </Text>
      ) : null}
      {routines.map((routine) => (
        <RoutineCard
          key={routine.id}
          areaId={areaId}
          routine={routine}
          editing={editingId === routine.id}
          stack={stack}
          busy={busy}
          pending={pending}
          run={run}
          onEdit={() => {
            setAdding(false);
            setEditingId(routine.id);
          }}
          onCloseEdit={() => setEditingId(null)}
        />
      ))}
      {adding ? (
        <Card>
          <RoutineEditor
            areaId={areaId}
            pending={pending}
            busy={busy}
            run={run}
            onDone={() => setAdding(false)}
          />
        </Card>
      ) : (
        <Button
          label="Add routine"
          variant="secondary"
          disabled={busy}
          onPress={() => {
            setEditingId(null);
            setAdding(true);
          }}
        />
      )}
      <SettingsButton
        label="Remove area"
        destructive
        disabled={busy}
        onPress={confirmRemove}
      />
    </View>
  );
}

function RoutineCard({
  areaId,
  routine,
  editing,
  stack,
  busy,
  pending,
  run,
  onEdit,
  onCloseEdit,
}: {
  readonly areaId: string;
  readonly routine: RoutineDto;
  readonly editing: boolean;
  readonly stack: ResponsibilityStack;
  readonly busy: boolean;
  readonly pending: string | null;
  readonly run: RunSave;
  readonly onEdit: () => void;
  readonly onCloseEdit: () => void;
}) {
  const [note, setNote] = useState("");
  const due = nextLine(routine);
  const doneKey = `done:${routine.id}`;

  const confirmDelete = useCallback(() => {
    Alert.alert("Delete routine?", "This cannot be undone.", [
      { text: "Cancel", style: "cancel" },
      {
        text: "Delete",
        style: "destructive",
        onPress: () => {
          void run({ op: "delete-routine", id: routine.id }, `delete:${routine.id}`);
        },
      },
    ]);
  }, [routine.id, run]);

  return (
    <Card>
      <View className="gap-1 px-4 pt-4">
        <Text weight="medium">{routine.name}</Text>
        <Text variant="caption" tone="muted">
          {routine.scheduleLabel}
        </Text>
        <Text variant="secondary" tone="muted">
          {lastDoneLine(routine)}
        </Text>
        {due ? (
          <Text variant="caption" tone="muted">
            {due}
          </Text>
        ) : null}
        {routine.items.length > 0 ? (
          <View className="mt-1 gap-0.5">
            {routine.items.map((item) => (
              <Text key={item.id} variant="secondary" tone="muted">
                {item.title}
              </Text>
            ))}
          </View>
        ) : null}
      </View>
      {editing ? (
        <RoutineEditor
          areaId={areaId}
          routine={routine}
          pending={pending}
          busy={busy}
          run={run}
          onDone={onCloseEdit}
        />
      ) : (
        <View className="gap-3 px-4 pt-3 pb-4">
          <TextField
            accessibilityLabel="What you did"
            placeholder="Note, if you want one"
            value={note}
            onChangeText={setNote}
          />
          <View className="flex-row flex-wrap gap-2">
            <Button
              label="I did this"
              size="sm"
              disabled={busy}
              loading={pending === doneKey}
              onPress={() => {
                void run(
                  { op: "mark-done", id: routine.id, note: note.trim() },
                  doneKey,
                ).then((saved) => {
                  if (saved) setNote("");
                });
              }}
            />
            {routine.openIssueId ? (
              <Button
                label="Open task"
                size="sm"
                variant="secondary"
                disabled={busy}
                onPress={() => {
                  const issueId = routine.openIssueId;
                  if (issueId) pushHref(responsibilityTaskHref(stack, issueId));
                }}
              />
            ) : null}
            <Button
              label="Edit"
              size="sm"
              variant="secondary"
              disabled={busy}
              onPress={onEdit}
            />
            <Button
              label="Delete"
              size="sm"
              variant="destructive"
              disabled={busy}
              onPress={confirmDelete}
            />
          </View>
        </View>
      )}
    </Card>
  );
}

function isLeadPreset(value: string): boolean {
  return LEAD_ITEMS.some((item) => item.value !== "custom" && item.value === value);
}

function scheduleSentence(input: {
  readonly cadence: Cadence;
  readonly weekday: string;
  readonly monthDay: string;
  readonly month: string;
  readonly leadDays: string;
}): string {
  const day = wholeNumber(input.monthDay);
  const lead = input.leadDays.trim() === "" ? 0 : (wholeNumber(input.leadDays) ?? 0);
  const needsDay = input.cadence !== "weekly" && input.cadence !== "daily";
  const needsMonth = input.cadence === "quarterly" || input.cadence === "yearly";
  const summary = formatScheduleSummary({
    cadence: input.cadence,
    weekday: input.cadence === "weekly" ? Number(input.weekday) : null,
    monthDay: needsDay && day ? day : null,
    month: needsMonth ? Number(input.month) : null,
  });
  if (lead <= 0) return summary;
  if (lead === 1) return `${summary}. The task shows up the day before.`;
  return `${summary}. The task shows up ${lead} days before.`;
}

function ChoicePills({
  label,
  selection,
  items,
  onChange,
}: {
  readonly label: string;
  readonly selection: string;
  readonly items: readonly {
    readonly value: string;
    readonly label: string;
    readonly accessibilityLabel?: string;
  }[];
  readonly onChange: (value: string) => void;
}) {
  return (
    <View className="gap-2">
      <Text variant="secondary" tone="muted">
        {label}
      </Text>
      <View className="flex-row flex-wrap gap-2">
        {items.map((item) => (
          <PillChip
            key={item.value}
            label={item.label}
            accessibilityLabel={item.accessibilityLabel ?? item.label}
            selected={selection === item.value}
            variant="settings"
            onPress={() => onChange(item.value)}
          />
        ))}
      </View>
    </View>
  );
}

function DayOfMonthField({
  value,
  onChange,
}: {
  readonly value: string;
  readonly onChange: (value: string) => void;
}) {
  const parsed = wholeNumber(value);
  const current = parsed !== null && parsed >= 1 && parsed <= 28 ? parsed : 1;
  const setDay = (next: number) => onChange(String(Math.min(28, Math.max(1, next))));
  return (
    <View className="flex-row items-center justify-between gap-3">
      <View className="min-w-0 flex-1">
        <Text variant="secondary">Due on day</Text>
        <Text variant="caption" tone="muted">
          Of the month
        </Text>
      </View>
      <View className="flex-row items-center gap-1">
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Earlier day"
          disabled={current <= 1}
          onPress={() => setDay(current - 1)}
          className={`size-11 items-center justify-center rounded-full bg-muted active:opacity-80${current <= 1 ? " opacity-40" : ""}`}
        >
          <Text weight="medium">−</Text>
        </Pressable>
        <TextField
          accessibilityLabel="Day of month"
          keyboardType="number-pad"
          size="compact"
          value={value}
          onChangeText={(text) => {
            if (text.trim() === "") {
              onChange("");
              return;
            }
            const next = wholeNumber(text);
            if (next === null) return;
            onChange(String(Math.min(28, next)));
          }}
          onBlur={() => {
            if (wholeNumber(value) === null) onChange(String(current));
          }}
          style={{ width: 52, textAlign: "center" }}
        />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Later day"
          disabled={current >= 28}
          onPress={() => setDay(current + 1)}
          className={`size-11 items-center justify-center rounded-full bg-muted active:opacity-80${current >= 28 ? " opacity-40" : ""}`}
        >
          <Text weight="medium">+</Text>
        </Pressable>
      </View>
    </View>
  );
}

function RoutineEditor({
  areaId,
  routine,
  pending,
  busy,
  run,
  onDone,
}: {
  readonly areaId: string;
  readonly routine?: RoutineDto;
  readonly pending: string | null;
  readonly busy: boolean;
  readonly run: RunSave;
  readonly onDone: () => void;
}) {
  const [name, setName] = useState(routine?.name ?? "");
  const [cadence, setCadence] = useState<Cadence>(cadenceOf(routine?.cadence));
  const [weekday, setWeekday] = useState(String(routine?.weekday ?? 1));
  const [monthDay, setMonthDay] = useState(String(routine?.monthDay ?? 1));
  const [month, setMonth] = useState(String(routine?.month ?? 1));
  const [leadDays, setLeadDays] = useState(String(routine?.leadDays ?? 0));
  const [customLead, setCustomLead] = useState(
    () => !isLeadPreset(String(routine?.leadDays ?? 0)),
  );
  const [targetCount, setTargetCount] = useState(
    routine?.targetCount ? String(routine.targetCount) : "",
  );
  const [showTarget, setShowTarget] = useState(Boolean(routine?.targetCount));
  const [lines, setLines] = useState(
    routine?.items.map((item) => item.title).join("\n") ?? "",
  );
  const [formError, setFormError] = useState<string | null>(null);
  const saveKey = `routine:${routine?.id ?? "new"}`;
  const needsDay = cadence !== "weekly" && cadence !== "daily";
  const needsMonth = cadence === "quarterly" || cadence === "yearly";

  const save = useCallback(() => {
    const trimmed = name.trim();
    if (!trimmed) {
      setFormError("A routine needs a name.");
      return;
    }
    const day = wholeNumber(monthDay);
    if (needsDay && (day === null || day < 1 || day > 28)) {
      setFormError("Pick a day from 1 to 28.");
      return;
    }
    const lead = leadDays.trim() === "" ? 0 : wholeNumber(leadDays);
    if (lead === null || lead > 366) {
      setFormError("Days early needs a whole number from 0 to 366.");
      return;
    }
    const targetRaw = showTarget ? targetCount.trim() : "";
    const target = targetRaw ? wholeNumber(targetRaw) : null;
    if (targetRaw && (target === null || target < 1 || target > 10000)) {
      setFormError("The target needs a whole number from 1 to 10000.");
      return;
    }
    setFormError(null);
    void run(
      {
        op: "save-routine",
        id: routine?.id,
        areaId,
        name: trimmed,
        cadence,
        weekday: cadence === "weekly" ? Number(weekday) : null,
        monthDay: needsDay ? day : null,
        month: needsMonth ? Number(month) : null,
        leadDays: lead,
        targetCount: target,
        items: checklistPayload(lines, routine?.items ?? []),
      },
      saveKey,
    ).then((saved) => {
      if (saved) onDone();
    });
  }, [
    areaId,
    cadence,
    leadDays,
    lines,
    month,
    monthDay,
    name,
    needsDay,
    needsMonth,
    onDone,
    routine?.id,
    routine?.items,
    run,
    saveKey,
    showTarget,
    targetCount,
    weekday,
  ]);

  const sentence = scheduleSentence({ cadence, weekday, monthDay, month, leadDays });

  return (
    <View className="gap-5 px-4 py-4">
      <Text accessibilityRole="header" weight="semibold">
        {sentence}
      </Text>
      <TextField
        accessibilityLabel="Routine name"
        label="Routine"
        placeholder="Renew prescription"
        value={name}
        onChangeText={setName}
        maxLength={120}
      />
      <ChoicePills
        label="Repeats"
        selection={cadence}
        items={CADENCE_ITEMS}
        onChange={(value) => setCadence(cadenceOf(value))}
      />
      {cadence === "weekly" ? (
        <ChoicePills
          label="On"
          selection={weekday}
          items={WEEKDAY_ITEMS}
          onChange={setWeekday}
        />
      ) : null}
      {needsMonth ? (
        <ChoicePills
          label={cadence === "yearly" ? "In" : "Starting in"}
          selection={month}
          items={MONTH_ITEMS}
          onChange={setMonth}
        />
      ) : null}
      {needsDay ? <DayOfMonthField value={monthDay} onChange={setMonthDay} /> : null}
      <ChoicePills
        label="Task shows up"
        selection={customLead ? "custom" : leadDays}
        items={LEAD_ITEMS}
        onChange={(value) => {
          if (value === "custom") {
            setCustomLead(true);
            return;
          }
          setCustomLead(false);
          setLeadDays(value);
        }}
      />
      {customLead ? (
        <TextField
          accessibilityLabel="Days early"
          label="Days before it is due"
          keyboardType="number-pad"
          value={leadDays}
          onChangeText={setLeadDays}
        />
      ) : null}
      <TextField
        accessibilityLabel="Steps"
        label="Steps"
        helperText="Each line is a step on the task."
        placeholder="Call the pharmacy"
        multiline
        value={lines}
        onChangeText={setLines}
      />
      {showTarget ? (
        <TextField
          accessibilityLabel="Target"
          label="Aim for"
          helperText="How many you want done. Optional."
          keyboardType="number-pad"
          value={targetCount}
          onChangeText={setTargetCount}
        />
      ) : (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Add a target"
          onPress={() => setShowTarget(true)}
          className="self-start py-1 active:opacity-70"
        >
          <Text variant="secondary" tone="primary">
            Add a target
          </Text>
        </Pressable>
      )}
      {formError ? (
        <Text variant="caption" tone="destructive">
          {formError}
        </Text>
      ) : null}
      <View className="flex-row gap-2">
        <View className="flex-1">
          <Button
            label="Cancel"
            variant="secondary"
            disabled={busy}
            onPress={onDone}
          />
        </View>
        <View className="flex-1">
          <Button
            label="Save"
            disabled={busy || name.trim().length === 0}
            loading={pending === saveKey}
            onPress={save}
          />
        </View>
      </View>
    </View>
  );
}

function TemplateBody({
  template,
  stack,
  write,
}: {
  readonly template: TemplateDto;
  readonly stack: ResponsibilityStack;
  readonly write: ReturnType<typeof useResponsibilityWrite>;
}) {
  const [name, setName] = useState(template.name);
  const [lines, setLines] = useState(template.items.map((item) => item.title).join("\n"));
  const { busy, pending, run } = write;

  const save = useCallback(() => {
    const trimmed = name.trim();
    if (!trimmed || busy) return;
    void run(
      {
        op: "save-template",
        id: template.id,
        name: trimmed,
        items: checklistPayload(lines, template.items),
      },
      "save-template",
    );
  }, [busy, lines, name, run, template.id, template.items]);

  const confirmDelete = useCallback(() => {
    Alert.alert(
      "Delete template?",
      "A task you already started keeps its checklist.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Delete",
          style: "destructive",
          onPress: () => {
            void run({ op: "delete-template", id: template.id }, "delete-template").then(
              (saved) => {
                if (saved) router.back();
              },
            );
          },
        },
      ],
    );
  }, [run, template.id]);

  return (
    <View className="gap-4">
      <Text variant="secondary" tone="muted">
        Use this when the situation comes up. Editing it later leaves a task you already started alone.
      </Text>
      <TextField
        accessibilityLabel="Template name"
        label="Name"
        value={name}
        onChangeText={setName}
        maxLength={120}
      />
      <TextField
        accessibilityLabel="Checklist"
        label="Checklist"
        placeholder="One step per line"
        multiline
        value={lines}
        onChangeText={setLines}
      />
      <Button
        label="Save template"
        disabled={busy || name.trim().length === 0}
        loading={pending === "save-template"}
        onPress={save}
      />
      <Button
        label="Start as task"
        variant="secondary"
        disabled={busy}
        loading={pending === "start"}
        onPress={() => {
          void run({ op: "start-template", id: template.id }, "start").then((saved) => {
            if (!saved || saved.queued) return;
            const issueId = stringField(saved.result, "issueId");
            if (issueId) pushHref(responsibilityTaskHref(stack, issueId));
          });
        }}
      />
      <SettingsButton
        label="Delete template"
        destructive
        disabled={busy}
        onPress={confirmDelete}
      />
    </View>
  );
}
