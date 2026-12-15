import { useCallback, useState } from "react";
import { Pressable, ScrollView, TextInput, View } from "react-native";
import { router } from "expo-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";

import { ScreenChrome } from "@/components/navigation/screen-chrome";
import { Button } from "@/components/ui/button";
import { Text } from "@/components/ui/text";
import { useNetworkStatus } from "@/src/network-status";
import { saveResponsibilities } from "@/src/offline/responsibilities";
import { queryKeys } from "@/src/query-client";
import {
  fetchResponsibilities,
  type RoutineDto,
  type TemplateDto,
} from "@/src/responsibilities-client";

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

export function ResponsibilitiesScreen({
  leading = "drawer",
}: {
  readonly leading?: "drawer" | "back";
} = {}) {
  const client = useQueryClient();
  const { offline } = useNetworkStatus();
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const query = useQuery({
    queryKey: queryKeys.responsibilities,
    queryFn: ({ signal }) => fetchResponsibilities(signal),
  });
  const data = query.data;

  const run = useCallback(
    async (body: Record<string, unknown>) => {
      setError(null);
      try {
        await saveResponsibilities(client, body, offline);
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : "Could not save.");
      }
    },
    [client, offline],
  );

  return (
    <ScreenChrome title="Responsibilities" leading={leading}>
      <ScrollView contentContainerClassName="gap-4 px-4 py-4">
        {error ? <Text variant="caption">{error}</Text> : null}
        {!data && query.isLoading ? <Text variant="secondary">Loading…</Text> : null}
        {data && data.areas.length === 0 ? (
          <Text>
            Add an area you want to stop carrying in your head.
          </Text>
        ) : null}
        {data?.areas.map((area) => (
          <Pressable
            key={area.id}
            accessibilityRole="button"
            className="min-h-11 justify-center"
            onPress={() => router.push(`/responsibilities/${area.id}`)}
          >
            <Text weight="medium">{area.name}</Text>
            <Text variant="caption" tone="muted">
              {area.routines.length === 0
                ? "No routines"
                : area.routines.map((routine) => routine.name).join(", ")}
            </Text>
          </Pressable>
        ))}
        <View className="flex-row items-center gap-2">
          <TextInput
            accessibilityLabel="New area"
            className="min-h-11 flex-1 rounded-md border border-border px-3 text-base text-foreground"
            placeholder="Add an area"
            value={name}
            onChangeText={setName}
          />
          <Button
            label="Add"
            size="sm"
            onPress={() => {
              const trimmed = name.trim();
              if (!trimmed) return;
              void run({ op: "create-area", name: trimmed }).then(() => setName(""));
            }}
          />
        </View>
        <Text variant="secondary" weight="medium">
          Templates
        </Text>
        {data?.templates.map((template) => (
          <Pressable
            key={template.id}
            accessibilityRole="button"
            className="min-h-11 justify-center"
            onPress={() => router.push(`/responsibilities/${template.id}`)}
          >
            <Text>{template.name}</Text>
          </Pressable>
        ))}
        <Button
          label="New template"
          size="sm"
          variant="secondary"
          onPress={() => void run({ op: "save-template", name: "Untitled list", items: [] })}
        />
      </ScrollView>
    </ScreenChrome>
  );
}

export function ResponsibilityDetailScreen({ id }: { readonly id: string }) {
  const client = useQueryClient();
  const { offline } = useNetworkStatus();
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const query = useQuery({
    queryKey: queryKeys.responsibilities,
    queryFn: ({ signal }) => fetchResponsibilities(signal),
  });
  const data = query.data;
  const area = data?.areas.find((row) => row.id === id) ?? null;
  const template = data?.templates.find((row) => row.id === id) ?? null;

  const run = useCallback(
    async (body: Record<string, unknown>) => {
      setError(null);
      try {
        const saved = await saveResponsibilities(client, body, offline);
        return saved;
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : "Could not save.");
        return null;
      }
    },
    [client, offline],
  );

  return (
    <ScreenChrome title={area?.name ?? template?.name ?? "Responsibilities"} leading="back">
      <ScrollView contentContainerClassName="gap-4 px-4 py-4">
        {error ? <Text variant="caption">{error}</Text> : null}
        {area ? (
          <AreaBody areaName={area.name} areaId={area.id} routines={area.routines} note={note} setNote={setNote} run={run} />
        ) : template ? (
          <TemplateBody template={template} run={run} />
        ) : query.isLoading ? (
          <Text variant="secondary">Loading…</Text>
        ) : (
          <Text variant="secondary">That one is no longer here.</Text>
        )}
      </ScrollView>
    </ScreenChrome>
  );
}

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

function AreaBody({
  areaId,
  areaName,
  routines,
  note,
  setNote,
  run,
}: {
  readonly areaId: string;
  readonly areaName: string;
  readonly routines: readonly RoutineDto[];
  readonly note: string;
  readonly setNote: (value: string) => void;
  readonly run: (body: Record<string, unknown>) => Promise<unknown>;
}) {
  const [adding, setAdding] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  return (
    <View className="gap-4">
      <Text variant="caption" tone="muted">
        {areaName}
      </Text>
      {routines.map((routine) => (
        <View key={routine.id} className="gap-2 rounded-lg border border-border p-3">
          <Text weight="medium">{routine.name}</Text>
          <Text variant="caption" tone="muted">
            {routine.scheduleLabel}
          </Text>
          <Text variant="secondary">
            {routine.lastDoneAt
              ? `Last done ${when(routine.lastDoneAt)}${routine.lastDoneNote ? ` · ${routine.lastDoneNote}` : ""}`
              : "Nothing recorded yet"}
          </Text>
          {routine.nextDue ? (
            <Text variant="caption" tone="muted">
              {routine.openIssueId ? "Open in Tasks · due " : "Next "}
              {when(routine.openIssueDue ?? routine.nextDue)}
            </Text>
          ) : null}
          {routine.openIssueId ? (
            <Pressable onPress={() => router.push(`/task/${routine.openIssueId}`)}>
              <Text variant="secondary">Open task</Text>
            </Pressable>
          ) : null}
          <Button
            label="I did this"
            size="sm"
            onPress={() => {
              void run({ op: "mark-done", id: routine.id, note }).then(() => setNote(""));
            }}
          />
          <Button
            label="Edit"
            size="sm"
            variant="secondary"
            onPress={() => {
              setAdding(false);
              setEditingId(routine.id);
            }}
          />
          {editingId === routine.id ? (
            <RoutineEditor
              areaId={areaId}
              routine={routine}
              onDone={() => setEditingId(null)}
              run={run}
            />
          ) : null}
        </View>
      ))}
      <TextInput
        accessibilityLabel="What you did"
        className="min-h-11 rounded-md border border-border px-3 text-base text-foreground"
        placeholder="Note, if you want one"
        value={note}
        onChangeText={setNote}
      />
      {adding ? (
        <RoutineEditor
          areaId={areaId}
          onDone={() => setAdding(false)}
          run={run}
        />
      ) : (
        <Button label="Add routine" size="sm" variant="secondary" onPress={() => setAdding(true)} />
      )}
    </View>
  );
}

function RoutineEditor({
  areaId,
  routine,
  onDone,
  run,
}: {
  readonly areaId: string;
  readonly routine?: RoutineDto;
  readonly onDone: () => void;
  readonly run: (body: Record<string, unknown>) => Promise<unknown>;
}) {
  const [name, setName] = useState(routine?.name ?? "");
  const [cadence, setCadence] = useState(routine?.cadence ?? "monthly");
  const [weekday, setWeekday] = useState(routine?.weekday ?? 1);
  const [monthDay, setMonthDay] = useState(String(routine?.monthDay ?? 1));
  const [month, setMonth] = useState(routine?.month ?? 1);
  const [leadDays, setLeadDays] = useState(String(routine?.leadDays ?? 0));
  const [lines, setLines] = useState(routine?.items.map((item) => item.title).join("\n") ?? "");
  const nextCadence =
    cadence === "weekly"
      ? "monthly"
      : cadence === "monthly"
        ? "quarterly"
        : cadence === "quarterly"
          ? "yearly"
          : cadence === "yearly"
            ? "daily"
            : "weekly";
  return (
    <View className="gap-2">
      <TextInput
        accessibilityLabel="Routine name"
        className="min-h-11 rounded-md border border-border px-3 text-base text-foreground"
        placeholder="Renew prescription"
        value={name}
        onChangeText={setName}
      />
      <Pressable
        accessibilityRole="button"
        className="min-h-11 justify-center"
        onPress={() => setCadence(nextCadence)}
      >
        <Text variant="secondary">How often: {cadence}</Text>
      </Pressable>
      {cadence === "weekly" ? (
        <Pressable
          accessibilityRole="button"
          className="min-h-11 justify-center"
          onPress={() => setWeekday((weekday + 1) % 7)}
        >
          <Text variant="secondary">Day: {WEEKDAYS[weekday]}</Text>
        </Pressable>
      ) : null}
      {cadence === "quarterly" || cadence === "yearly" ? (
        <Pressable
          accessibilityRole="button"
          className="min-h-11 justify-center"
          onPress={() => setMonth(month === 12 ? 1 : month + 1)}
        >
          <Text variant="secondary">
            {cadence === "yearly" ? "Month" : "Starting month"}: {MONTHS[month - 1]}
          </Text>
        </Pressable>
      ) : null}
      {cadence !== "weekly" && cadence !== "daily" ? (
        <TextInput
          accessibilityLabel="Day of month"
          className="min-h-11 rounded-md border border-border px-3 text-base text-foreground"
          keyboardType="number-pad"
          placeholder="Day of month"
          value={monthDay}
          onChangeText={setMonthDay}
        />
      ) : null}
      <TextInput
        accessibilityLabel="Days ahead"
        className="min-h-11 rounded-md border border-border px-3 text-base text-foreground"
        keyboardType="number-pad"
        placeholder="Days ahead"
        value={leadDays}
        onChangeText={setLeadDays}
      />
      <TextInput
        accessibilityLabel="Checklist"
        className="min-h-24 rounded-md border border-border px-3 py-2 text-base text-foreground"
        multiline
        placeholder="One step per line"
        value={lines}
        onChangeText={setLines}
      />
      <Button
        label="Save routine"
        size="sm"
        onPress={() => {
          const day = Number(monthDay);
          void run({
            op: "save-routine",
            id: routine?.id,
            areaId,
            name,
            cadence,
            weekday: cadence === "weekly" ? weekday : null,
            monthDay: cadence === "weekly" || cadence === "daily" ? null : day,
            month: cadence === "quarterly" || cadence === "yearly" ? month : null,
            leadDays: Number(leadDays) || 0,
            targetCount: routine?.targetCount ?? null,
            items: lines
              .split("\n")
              .map((title) => title.trim())
              .filter(Boolean)
              .map((title) => {
                const existing = routine?.items.find((item) => item.title === title);
                return existing ? { id: existing.id, title } : { title };
              }),
          }).then(() => onDone());
        }}
      />
    </View>
  );
}

function TemplateBody({
  template,
  run,
}: {
  readonly template: TemplateDto;
  readonly run: (body: Record<string, unknown>) => Promise<{ result?: { issueId?: string } } | null>;
}) {
  const [name, setName] = useState(template.name);
  const [lines, setLines] = useState(template.items.map((item) => item.title).join("\n"));
  return (
    <View className="gap-2">
      <Text variant="secondary">
        Use this when the situation comes up. Editing it later leaves a task you already started alone.
      </Text>
      <TextInput
        accessibilityLabel="Template name"
        className="min-h-11 rounded-md border border-border px-3 text-base text-foreground"
        value={name}
        onChangeText={setName}
      />
      <TextInput
        accessibilityLabel="Checklist"
        className="min-h-32 rounded-md border border-border px-3 py-2 text-base text-foreground"
        multiline
        value={lines}
        onChangeText={setLines}
      />
      <Button
        label="Save template"
        size="sm"
        onPress={() =>
          void run({
            op: "save-template",
            id: template.id,
            name,
            items: lines
              .split("\n")
              .map((title) => title.trim())
              .filter(Boolean)
              .map((title) => {
                const existing = template.items.find((item) => item.title === title);
                return existing ? { id: existing.id, title } : { title };
              }),
          })
        }
      />
      <Button
        label="Start as task"
        size="sm"
        variant="secondary"
        onPress={() => {
          void run({ op: "start-template", id: template.id }).then((saved) => {
            const issueId = saved && "result" in saved ? saved.result?.issueId : undefined;
            if (typeof issueId === "string") router.push(`/task/${issueId}`);
          });
        }}
      />
    </View>
  );
}
