import { useCallback, useMemo, useState } from "react";
import { View } from "react-native";
import * as Haptics from "expo-haptics";

import { Button } from "@/components/ui/button";
import { PillChip } from "@/components/ui/pill-chip";
import { Text } from "@/components/ui/text";
import { TextField } from "@/components/ui/text-field";
import { formatScheduleSummary } from "@/lib/lists/schedule";
import type { ChecklistItemDto, RoutineDto } from "@/src/routines-client";
import type { RunRoutineSave } from "./routines-state";

const CADENCES = [
  { value: "daily", label: "Daily" },
  { value: "weekly", label: "Weekly" },
  { value: "monthly", label: "Monthly" },
  { value: "quarterly", label: "Every 3 months" },
  { value: "yearly", label: "Yearly" },
] as const;
const LEADS = [
  { value: "0", label: "On the day" },
  { value: "1", label: "1 day before" },
  { value: "3", label: "3 days before" },
  { value: "7", label: "1 week before" },
  { value: "14", label: "2 weeks before" },
  { value: "custom", label: "Custom" },
] as const;
const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTH_NAMES = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map(
  (label, index) => ({ value: String(index), label, accessibilityLabel: WEEKDAYS[index] }),
);
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"].map(
  (label, index) => ({ value: String(index + 1), label, accessibilityLabel: MONTH_NAMES[index] }),
);
type Cadence = (typeof CADENCES)[number]["value"];

function number(value: string) {
  return /^\d+$/.test(value.trim()) ? Number(value) : null;
}

function checklist(lines: string, existing: readonly ChecklistItemDto[]) {
  return lines.split("\n").map((line) => line.trim()).filter(Boolean).map((title) => {
    const saved = existing.find((item) => item.title === title);
    return saved ? { id: saved.id, title } : { title };
  });
}

function Choices({
  label,
  value,
  items,
  onChange,
}: {
  readonly label: string;
  readonly value: string;
  readonly items: readonly {
    readonly value: string;
    readonly label: string;
    readonly accessibilityLabel?: string;
  }[];
  readonly onChange: (value: string) => void;
}) {
  return (
    <View className="gap-2">
      <Text variant="secondary" tone="muted">{label}</Text>
      <View className="flex-row flex-wrap gap-2">
        {items.map((item) => (
          <PillChip
            key={item.value}
            label={item.label}
            accessibilityLabel={`${label}: ${item.accessibilityLabel ?? item.label}`}
            selected={item.value === value}
            variant="settings"
            onPress={() => {
              void Haptics.selectionAsync();
              onChange(item.value);
            }}
          />
        ))}
      </View>
    </View>
  );
}

export function RoutineEditor({
  areaId,
  routine,
  busy,
  pending,
  run,
  onDone,
}: {
  readonly areaId: string;
  readonly routine?: RoutineDto;
  readonly busy: boolean;
  readonly pending: string | null;
  readonly run: RunRoutineSave;
  readonly onDone: () => void;
}) {
  const initialCadence = CADENCES.some((item) => item.value === routine?.cadence)
    ? (routine?.cadence as Cadence)
    : "monthly";
  const [name, setName] = useState(routine?.name ?? "");
  const [cadence, setCadence] = useState<Cadence>(initialCadence);
  const [weekday, setWeekday] = useState(String(routine?.weekday ?? 1));
  const [monthDay, setMonthDay] = useState(String(routine?.monthDay ?? 1));
  const [month, setMonth] = useState(String(routine?.month ?? 1));
  const [leadDays, setLeadDays] = useState(String(routine?.leadDays ?? 0));
  const [customLead, setCustomLead] = useState(
    !LEADS.some((item) => item.value !== "custom" && item.value === String(routine?.leadDays ?? 0)),
  );
  const [target, setTarget] = useState(routine?.targetCount ? String(routine.targetCount) : "");
  const [lines, setLines] = useState(routine?.items.map((item) => item.title).join("\n") ?? "");
  const [attempted, setAttempted] = useState(false);
  const needsDay = cadence !== "daily" && cadence !== "weekly";
  const needsMonth = cadence === "quarterly" || cadence === "yearly";
  const day = number(monthDay);
  const lead = leadDays.trim() === "" ? 0 : number(leadDays);
  const targetNumber = target.trim() === "" ? null : number(target);
  const invalidName = !name.trim();
  const invalidDay = needsDay && (day === null || day < 1 || day > 28);
  const invalidLead = lead === null || lead < 0 || lead > 366;
  const invalidTarget =
    Boolean(target.trim()) &&
    (targetNumber === null || targetNumber < 1 || targetNumber > 10000);
  const nameError = attempted && invalidName ? "Enter a routine name." : null;
  const dayError = attempted && invalidDay
    ? "Use a day from 1 to 28."
    : null;
  const leadError = attempted && invalidLead
    ? "Use a whole number from 0 to 366."
    : null;
  const targetError = attempted && invalidTarget
    ? "Use a whole number from 1 to 10,000."
    : null;
  const invalid = invalidName || invalidDay || invalidLead || invalidTarget;
  const summary = useMemo(() => formatScheduleSummary({
    cadence,
    weekday: cadence === "weekly" ? Number(weekday) : null,
    monthDay: needsDay && day ? day : null,
    month: needsMonth ? Number(month) : null,
  }), [cadence, day, month, needsDay, needsMonth, weekday]);
  const saveKey = `routine:${routine?.id ?? "new"}`;

  const save = useCallback(() => {
    setAttempted(true);
    if (invalid || lead === null) return;
    void run({
      op: "save-routine",
      id: routine?.id,
      areaId,
      name: name.trim(),
      cadence,
      weekday: cadence === "weekly" ? Number(weekday) : null,
      monthDay: needsDay ? day : null,
      month: needsMonth ? Number(month) : null,
      leadDays: lead,
      targetCount: targetNumber,
      items: checklist(lines, routine?.items ?? []),
    }, saveKey).then((saved) => {
      if (saved) onDone();
    });
  }, [areaId, cadence, day, invalid, lead, lines, month, name, needsDay, needsMonth, onDone, routine, run, saveKey, targetNumber, weekday]);

  return (
    <View className="gap-5 px-4 py-4">
      <View className="gap-1">
        <Text accessibilityRole="header" weight="semibold">{summary}</Text>
        <Text variant="caption" tone="muted">
          A task appears {lead === 0 ? "when it is due" : `${lead ?? "—"} day${lead === 1 ? "" : "s"} before it is due`}.
        </Text>
      </View>
      <TextField
        accessibilityLabel="Routine name"
        label="Routine"
        placeholder="Renew prescription"
        value={name}
        onChangeText={setName}
        maxLength={120}
        error={nameError}
      />
      <Choices label="Cadence" value={cadence} items={CADENCES} onChange={(value) => setCadence(value as Cadence)} />
      {cadence === "weekly" ? <Choices label="Day" value={weekday} items={DAYS} onChange={setWeekday} /> : null}
      {needsMonth ? <Choices label="Month" value={month} items={MONTHS} onChange={setMonth} /> : null}
      {needsDay ? (
        <TextField
          accessibilityLabel="Day of month"
          label="Day of month"
          error={dayError}
          helperText={dayError ? undefined : "Between 1 and 28"}
          keyboardType="number-pad"
          value={monthDay}
          onChangeText={setMonthDay}
        />
      ) : null}
      <Choices
        label="Task lead time"
        value={customLead ? "custom" : leadDays}
        items={LEADS}
        onChange={(value) => {
          setCustomLead(value === "custom");
          if (value !== "custom") setLeadDays(value);
        }}
      />
      {customLead ? (
        <TextField
          accessibilityLabel="Days before due"
          label="Days before due"
          error={leadError}
          helperText={leadError ? undefined : "When Pearl should create the task"}
          keyboardType="number-pad"
          value={leadDays}
          onChangeText={setLeadDays}
        />
      ) : null}
      <TextField
        accessibilityLabel="Routine steps"
        label="Steps"
        helperText="One checklist step per line"
        placeholder={"Call the pharmacy\nPick up prescription"}
        multiline
        value={lines}
        onChangeText={setLines}
      />
      <TextField
        accessibilityLabel="Completion target"
        label="Completion target (optional)"
        error={targetError}
        helperText={targetError ? undefined : "How many completions you are aiming for"}
        keyboardType="number-pad"
        value={target}
        onChangeText={setTarget}
      />
      {(nameError || dayError || leadError || targetError) ? (
        <Text accessibilityRole="alert" variant="caption" tone="destructive">
          {nameError ?? dayError ?? leadError ?? targetError}
        </Text>
      ) : null}
      <View className="flex-row gap-2">
        <View className="flex-1"><Button label="Cancel" variant="secondary" disabled={busy} onPress={onDone} /></View>
        <View className="flex-1"><Button label="Save routine" disabled={busy} loading={pending === saveKey} onPress={save} /></View>
      </View>
    </View>
  );
}
