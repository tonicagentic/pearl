import { useCallback, useState, type ReactNode } from "react";
import {
  ActionSheetIOS,
  Alert,
  Platform,
  Pressable,
  ScrollView,
  View,
} from "react-native";
import { router, type Href } from "expo-router";
import { useCSSVariable } from "uniwind";

import { ScreenChrome } from "@/components/navigation/screen-chrome";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ErrorState } from "@/components/ui/error-state";
import { Icon } from "@/components/ui/icon";
import { MoreVerticalIcon } from "@/components/ui/icons";
import { LoadingCenter } from "@/components/ui/loading-center";
import { OfflineBanner } from "@/components/ui/offline-banner";
import { RetryBanner } from "@/components/ui/retry-banner";
import { SettingsButton } from "@/components/ui/settings-form";
import { Text } from "@/components/ui/text";
import { TextField } from "@/components/ui/text-field";
import { hubListContentBottom } from "@/components/ui/hub-list-padding";
import { queryErrorMessage, showQueryErrorBanner } from "@/src/query-client";
import { routineTaskHref, type RoutinesStack } from "@/src/routines-hrefs";
import type { RoutineAreaDto, RoutineDto, TemplateDto } from "@/src/routines-client";
import { RoutineEditor } from "./routine-editor";
import { resultString, useRoutinesQuery, useRoutineWrite } from "./routines-state";

function push(href: string) {
  router.push(href as Href);
}

function dateLabel(value: string | null) {
  if (!value) return null;
  const [year, month, day] = value.slice(0, 10).split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day)).toLocaleDateString(undefined, {
    month: "short", day: "numeric", timeZone: "UTC",
  });
}

function confirm(title: string, message: string, action: string, onConfirm: () => void) {
  Alert.alert(title, message, [
    { text: "Cancel", style: "cancel" },
    { text: action, style: "destructive", onPress: onConfirm },
  ]);
}

function RoutineCard({
  areaId,
  routine,
  stack,
  write,
}: {
  readonly areaId: string;
  readonly routine: RoutineDto;
  readonly stack: RoutinesStack;
  readonly write: ReturnType<typeof useRoutineWrite>;
}) {
  const [editing, setEditing] = useState(false);
  const [note, setNote] = useState("");
  const doneKey = `done:${routine.id}`;
  const remove = useCallback(() => confirm(
    "Delete routine?",
    "This cannot be undone. Tasks already created will stay.",
    "Delete",
    () => { void write.run({ op: "delete-routine", id: routine.id }, `delete:${routine.id}`); },
  ), [routine.id, write]);
  const openActions = useCallback(() => {
    if (Platform.OS === "ios") {
      ActionSheetIOS.showActionSheetWithOptions(
        {
          options: ["Cancel", "Edit routine", "Delete routine"],
          cancelButtonIndex: 0,
          destructiveButtonIndex: 2,
          title: routine.name,
        },
        (index) => {
          if (index === 1) setEditing(true);
          if (index === 2) remove();
        },
      );
      return;
    }
    Alert.alert(routine.name, undefined, [
      { text: "Edit routine", onPress: () => setEditing(true) },
      { text: "Delete routine", style: "destructive", onPress: remove },
      { text: "Cancel", style: "cancel" },
    ]);
  }, [remove, routine.name]);

  if (editing) {
    return (
      <Card>
        <RoutineEditor
          areaId={areaId}
          routine={routine}
          busy={write.busy}
          pending={write.pending}
          run={write.run}
          onDone={() => setEditing(false)}
        />
      </Card>
    );
  }

  const due = dateLabel(routine.openIssueDue ?? routine.nextDue);
  const lastDone = dateLabel(routine.lastDoneAt);
  return (
    <Card>
      <View className="gap-3 px-4 py-4">
        <View className="flex-row items-start gap-3">
          <View className="min-w-0 flex-1 gap-1">
            <Text weight="semibold">{routine.name}</Text>
            <Text variant="caption" tone="muted">{routine.scheduleLabel}</Text>
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`More actions for ${routine.name}`}
            hitSlop={8}
            onPress={openActions}
            className="size-11 items-center justify-center rounded-full active:bg-muted"
          >
            <Icon as={MoreVerticalIcon} size={20} className="text-muted-foreground" />
          </Pressable>
        </View>
        {routine.openIssueId ? (
          <Button
            label={[
              due ? `Open task · due ${due}` : "Open task",
              routine.targetCount ? `target ${routine.targetCount}` : null,
            ].filter(Boolean).join(" · ")}
            disabled={write.busy}
            onPress={() => {
              const id = routine.openIssueId;
              if (id) push(routineTaskHref(stack, id));
            }}
          />
        ) : (
          <View className="rounded-xl bg-muted px-3 py-2">
            <Text variant="secondary">
              {[
                due ? `Next due ${due}` : "No upcoming date",
                routine.targetCount ? `target ${routine.targetCount}` : null,
              ].filter(Boolean).join(" · ")}
            </Text>
          </View>
        )}
        {routine.items.length > 0 ? (
          <View className="gap-1">
            <Text variant="caption" weight="medium">Checklist · {routine.items.length} steps</Text>
            {routine.items.slice(0, 3).map((item) => (
              <Text key={item.id} variant="secondary" tone="muted">○  {item.title}</Text>
            ))}
            {routine.items.length > 3 ? <Text variant="caption" tone="muted">+{routine.items.length - 3} more</Text> : null}
          </View>
        ) : null}
        <Text variant="caption" tone="muted">
          {lastDone ? `Last done ${lastDone}${routine.lastDoneNote ? ` · ${routine.lastDoneNote}` : ""}` : "Not completed yet"}
        </Text>
        <TextField
          accessibilityLabel={`Completion note for ${routine.name}`}
          placeholder="Optional completion note"
          value={note}
          onChangeText={setNote}
        />
        <Button
          label="Mark done"
          variant={routine.openIssueId ? "secondary" : "primary"}
          disabled={write.busy}
          loading={write.pending === doneKey}
          onPress={() => {
            void write.run({ op: "mark-done", id: routine.id, note: note.trim() }, doneKey)
              .then((saved) => { if (saved) setNote(""); });
          }}
        />
      </View>
    </Card>
  );
}

function AreaDetail({
  area,
  stack,
  write,
}: {
  readonly area: RoutineAreaDto;
  readonly stack: RoutinesStack;
  readonly write: ReturnType<typeof useRoutineWrite>;
}) {
  const [adding, setAdding] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [name, setName] = useState(area.name);
  return (
    <View className="gap-4">
      {renaming ? (
        <Card>
          <View className="gap-3 px-4 py-4">
            <TextField accessibilityLabel="Area name" label="Area name" value={name} onChangeText={setName} maxLength={80} />
            <View className="flex-row gap-2">
              <View className="flex-1"><Button label="Cancel" variant="secondary" disabled={write.busy} onPress={() => setRenaming(false)} /></View>
              <View className="flex-1"><Button label="Save name" disabled={write.busy || !name.trim()} loading={write.pending === "rename-area"} onPress={() => {
                void write.run({ op: "rename-area", id: area.id, name: name.trim() }, "rename-area").then((saved) => {
                  if (saved) setRenaming(false);
                });
              }} /></View>
            </View>
          </View>
        </Card>
      ) : (
        <Pressable accessibilityRole="button" onPress={() => setRenaming(true)} className="min-h-11 justify-center self-start">
          <Text variant="secondary" tone="primary">Rename area</Text>
        </Pressable>
      )}
      {area.routines.length === 0 && !adding ? (
        <View className="rounded-[16px] bg-muted px-4 py-4">
          <Text variant="secondary" tone="muted">No routines yet. Add one and Pearl will create a task when it is due.</Text>
        </View>
      ) : area.routines.map((routine) => (
        <RoutineCard key={routine.id} areaId={area.id} routine={routine} stack={stack} write={write} />
      ))}
      {adding ? (
        <Card>
          <RoutineEditor areaId={area.id} busy={write.busy} pending={write.pending} run={write.run} onDone={() => setAdding(false)} />
        </Card>
      ) : <Button label="Add routine" variant="secondary" disabled={write.busy} onPress={() => setAdding(true)} />}
      <SettingsButton
        label="Delete area"
        destructive
        disabled={write.busy}
        onPress={() => confirm(
          "Delete area?",
          "Its routines will be deleted. Tasks already created will stay.",
          "Delete area",
          () => { void write.run({ op: "untrack-area", id: area.id }, "delete-area").then((saved) => { if (saved) router.back(); }); },
        )}
      />
    </View>
  );
}

function TemplateDetail({
  template,
  stack,
  write,
}: {
  readonly template: TemplateDto;
  readonly stack: RoutinesStack;
  readonly write: ReturnType<typeof useRoutineWrite>;
}) {
  const [name, setName] = useState(template.name);
  const [lines, setLines] = useState(template.items.map((item) => item.title).join("\n"));
  const save = () => {
    const items = lines.split("\n").map((title) => title.trim()).filter(Boolean).map((title) => {
      const current = template.items.find((item) => item.title === title);
      return current ? { id: current.id, title } : { title };
    });
    void write.run({ op: "save-template", id: template.id, name: name.trim(), items }, "save-template");
  };
  return (
    <View className="gap-4">
      <Text variant="secondary" tone="muted">
        Start a task from this reusable checklist. Existing tasks are not changed when you edit it.
      </Text>
      <TextField accessibilityLabel="Template name" label="Name" value={name} onChangeText={setName} maxLength={120} />
      <TextField accessibilityLabel="Template checklist" label="Checklist steps" helperText="One step per line" placeholder={"Pack boxes\nBook movers"} multiline value={lines} onChangeText={setLines} />
      <Button label="Save template" disabled={write.busy || !name.trim()} loading={write.pending === "save-template"} onPress={save} />
      <Button
        label="Start task with this checklist"
        variant="secondary"
        disabled={write.busy}
        loading={write.pending === "start-template"}
        onPress={() => {
          void write.run({ op: "start-template", id: template.id }, "start-template").then((saved) => {
            if (!saved || saved.queued) return;
            const issueId = resultString(saved.result, "issueId");
            if (issueId) push(routineTaskHref(stack, issueId));
          });
        }}
      />
      <SettingsButton label="Delete template" destructive disabled={write.busy} onPress={() => confirm(
        "Delete template?",
        "Tasks already started keep their checklists.",
        "Delete template",
        () => { void write.run({ op: "delete-template", id: template.id }, "delete-template").then((saved) => { if (saved) router.back(); }); },
      )} />
    </View>
  );
}

export function RoutineDetailScreen({ id, stack }: { readonly id: string; readonly stack: RoutinesStack }) {
  const { query, offline } = useRoutinesQuery();
  const write = useRoutineWrite();
  const backgroundColor = useCSSVariable("--color-background") as string | undefined;
  const area = query.data?.areas.find((item) => item.id === id) ?? null;
  const template = area ? null : query.data?.templates.find((item) => item.id === id) ?? null;
  let body: ReactNode;
  if (query.data == null && query.isPending) body = <LoadingCenter />;
  else if (query.data == null && offline) body = <ErrorState variant="offline" />;
  else if (query.data == null) body = <ErrorState message={queryErrorMessage(query.error, "We couldn't load this routine.")} onRetry={() => void query.refetch()} retrying={query.isRefetching} />;
  else if (!area && !template) body = <ErrorState variant="not-found" title="That routine is no longer here" onBack={() => router.back()} />;
  else body = (
    <ScrollView
      className="flex-1"
      contentInsetAdjustmentBehavior="automatic"
      keyboardShouldPersistTaps="handled"
      showsVerticalScrollIndicator={false}
      contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 8, paddingBottom: hubListContentBottom({ withFab: false }), gap: 12 }}
    >
      <OfflineBanner compact className="px-0" />
      {showQueryErrorBanner(offline, query.error) ? <RetryBanner message="Could not refresh routines." onPress={() => void query.refetch()} /> : null}
      {write.error ? <Text accessibilityRole="alert" variant="caption" tone="destructive">{write.error}</Text> : null}
      {write.notice ? <Text accessibilityRole="alert" variant="caption" tone="muted">{write.notice}</Text> : null}
      {area ? <AreaDetail area={area} stack={stack} write={write} /> : null}
      {template ? <TemplateDetail template={template} stack={stack} write={write} /> : null}
    </ScrollView>
  );
  return (
    <ScreenChrome title={area?.name ?? template?.name ?? "Routines"} leading="back">
      <View style={{ flex: 1, backgroundColor }}>{body}</View>
    </ScreenChrome>
  );
}
