"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

type ChecklistItem = {
  readonly id: string;
  readonly title: string;
  readonly notes: string | null;
  readonly sortIndex: number;
};

type Routine = {
  readonly id: string;
  readonly name: string;
  readonly cadence: string | null;
  readonly weekday: number | null;
  readonly monthDay: number | null;
  readonly month: number | null;
  readonly leadDays: number;
  readonly targetCount: number | null;
  readonly scheduleLabel: string;
  readonly nextDue: string | null;
  readonly openIssueId: string | null;
  readonly openIssueDue: string | null;
  readonly lastDoneAt: string | null;
  readonly lastDoneNote: string | null;
  readonly items: readonly ChecklistItem[];
};

type AreaRow = {
  readonly id: string;
  readonly name: string;
  readonly routines: readonly Routine[];
};

type TemplateRow = {
  readonly id: string;
  readonly name: string;
  readonly items: readonly ChecklistItem[];
};

type Workspace = {
  readonly areas: readonly AreaRow[];
  readonly templates: readonly TemplateRow[];
};

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

async function postOp(body: Record<string, unknown>) {
  const response = await fetch("/api/responsibilities", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  const payload = (await response.json().catch(() => ({}))) as { error?: string; issueId?: string };
  if (!response.ok) throw new Error(payload.error ?? "Could not save.");
  return payload;
}

function formatWhen(iso: string | null): string | null {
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

function lastDoneLine(routine: Routine): string {
  if (!routine.lastDoneAt) return "Nothing recorded yet";
  const when = formatWhen(routine.lastDoneAt);
  return routine.lastDoneNote ? `Last done ${when} · ${routine.lastDoneNote}` : `Last done ${when}`;
}

export function ResponsibilitiesWorkspace() {
  const [workspace, setWorkspace] = useState<Workspace | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selection, setSelection] = useState<{ kind: "area" | "template"; id: string } | null>(null);
  const [areaName, setAreaName] = useState("");
  const [busy, setBusy] = useState(false);

  const reload = useCallback(async () => {
    const response = await fetch("/api/responsibilities");
    const payload = (await response.json()) as Workspace & { error?: string };
    if (!response.ok) throw new Error(payload.error ?? "Could not load responsibilities.");
    setWorkspace({ areas: payload.areas ?? [], templates: payload.templates ?? [] });
  }, []);

  useEffect(() => {
    void reload().catch((cause: unknown) => {
      setError(cause instanceof Error ? cause.message : "Could not load responsibilities.");
    });
  }, [reload]);

  const run = async (body: Record<string, unknown>) => {
    setBusy(true);
    setError(null);
    try {
      const result = await postOp(body);
      await reload();
      return result;
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save.");
      return null;
    } finally {
      setBusy(false);
    }
  };

  const areas = workspace?.areas ?? [];
  const templates = workspace?.templates ?? [];
  const selectedArea = selection?.kind === "area" ? areas.find((row) => row.id === selection.id) : null;
  const selectedTemplate =
    selection?.kind === "template" ? templates.find((row) => row.id === selection.id) : null;

  return (
    <div className="flex min-h-0 flex-1">
      <aside className="flex w-64 shrink-0 flex-col gap-4 overflow-y-auto border-r px-3 py-4">
        <div>
          <p className="px-2 pb-1 text-[11px] font-medium text-muted-foreground">Areas</p>
          {areas.length === 0 ? (
            <p className="px-2 text-sm text-muted-foreground">None yet</p>
          ) : (
            areas.map((area) => (
              <button
                key={area.id}
                className={`flex h-8 w-full items-center rounded-md px-2 text-left text-sm ${
                  selectedArea?.id === area.id ? "bg-muted/60 text-foreground" : "text-muted-foreground hover:bg-muted/40"
                }`}
                onClick={() => setSelection({ kind: "area", id: area.id })}
                type="button"
              >
                {area.name}
              </button>
            ))
          )}
          <form
            className="mt-2 flex gap-1 px-1"
            onSubmit={(event) => {
              event.preventDefault();
              const name = areaName.trim();
              if (!name) return;
              void run({ op: "create-area", name }).then((result) => {
                if (!result) return;
                setAreaName("");
                const created = (result as { area?: { id: string } }).area;
                if (created?.id) setSelection({ kind: "area", id: created.id });
              });
            }}
          >
            <Input
              aria-label="New area"
              placeholder="Add an area"
              value={areaName}
              onChange={(event) => setAreaName(event.target.value)}
            />
            <Button disabled={busy} size="sm" type="submit">
              Add
            </Button>
          </form>
        </div>
        <div>
          <p className="px-2 pb-1 text-[11px] font-medium text-muted-foreground">Templates</p>
          {templates.map((template) => (
            <button
              key={template.id}
              className={`flex h-8 w-full items-center rounded-md px-2 text-left text-sm ${
                selectedTemplate?.id === template.id
                  ? "bg-muted/60 text-foreground"
                  : "text-muted-foreground hover:bg-muted/40"
              }`}
              onClick={() => setSelection({ kind: "template", id: template.id })}
              type="button"
            >
              {template.name}
            </button>
          ))}
          <Button
            className="mt-1"
            disabled={busy}
            size="sm"
            type="button"
            variant="ghost"
            onClick={() => {
              void run({
                op: "save-template",
                name: "Untitled list",
                items: [],
              }).then(async (result) => {
                const id = (result as { id?: string } | null)?.id;
                if (id) setSelection({ kind: "template", id });
              });
            }}
          >
            New template
          </Button>
        </div>
      </aside>
      <main className="min-w-0 flex-1 overflow-y-auto px-6 py-6">
        {error ? (
          <p className="mb-4 rounded-lg border border-destructive/40 bg-destructive/5 px-3 py-2 text-sm text-destructive">
            {error}
          </p>
        ) : null}
        {!workspace ? (
          <p className="text-sm text-muted-foreground">Loading responsibilities…</p>
        ) : selectedArea ? (
          <AreaDetail
            area={selectedArea}
            busy={busy}
            onChange={(body) => run(body)}
            onRemove={() => {
              void run({ op: "untrack-area", id: selectedArea.id }).then(() => setSelection(null));
            }}
          />
        ) : selectedTemplate ? (
          <TemplateDetail
            busy={busy}
            template={selectedTemplate}
            onChange={(body) => run(body)}
            onStart={async () => {
              const result = await run({ op: "start-template", id: selectedTemplate.id });
              return (result as { issueId?: string } | null)?.issueId ?? null;
            }}
          />
        ) : (
          <div className="mx-auto max-w-md pt-16 text-sm text-muted-foreground">
            <p className="text-base text-foreground">Add an area you want to stop carrying in your head.</p>
            <p className="mt-2">
              Apartment, self-care, finances, startup. A routine shows up as one task when it is due, and keeps the last time you handled it.
            </p>
          </div>
        )}
      </main>
    </div>
  );
}

function AreaDetail({
  area,
  busy,
  onChange,
  onRemove,
}: {
  readonly area: AreaRow;
  readonly busy: boolean;
  readonly onChange: (body: Record<string, unknown>) => Promise<unknown>;
  readonly onRemove: () => void;
}) {
  const [adding, setAdding] = useState(false);
  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-6">
      <div className="flex items-start justify-between gap-3">
        <h1 className="text-xl font-semibold tracking-tight">{area.name}</h1>
        <Button disabled={busy} size="sm" type="button" variant="ghost" onClick={onRemove}>
          Remove area
        </Button>
      </div>
      {area.routines.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          No routines yet. Add the thing you keep wondering whether you did.
        </p>
      ) : (
        <ul className="flex flex-col gap-3">
          {area.routines.map((routine) => (
            <RoutineCard
              key={routine.id}
              areaId={area.id}
              busy={busy}
              routine={routine}
              onChange={onChange}
            />
          ))}
        </ul>
      )}
      {adding ? (
        <RoutineForm
          busy={busy}
          onCancel={() => setAdding(false)}
          onSave={async (body) => {
            const result = await onChange({ ...body, op: "save-routine", areaId: area.id });
            if (result) setAdding(false);
          }}
        />
      ) : (
        <Button disabled={busy} size="sm" type="button" variant="outline" onClick={() => setAdding(true)}>
          Add routine
        </Button>
      )}
    </div>
  );
}

function RoutineCard({
  areaId,
  routine,
  busy,
  onChange,
}: {
  readonly areaId: string;
  readonly routine: Routine;
  readonly busy: boolean;
  readonly onChange: (body: Record<string, unknown>) => Promise<unknown>;
}) {
  const [note, setNote] = useState("");
  const [editing, setEditing] = useState(false);
  const next = formatWhen(routine.openIssueDue ?? routine.nextDue);
  return (
    <li className="rounded-lg border bg-card p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="font-medium">{routine.name}</p>
        <p className="text-xs text-muted-foreground">{routine.scheduleLabel}</p>
      </div>
      <p className="mt-1 text-sm text-muted-foreground">{lastDoneLine(routine)}</p>
      {next ? (
        <p className="mt-1 text-sm text-muted-foreground">
          {routine.openIssueId ? "Open in Tasks · due " : "Next "}
          {next}
          {routine.targetCount ? ` · target ${routine.targetCount}` : ""}
          {routine.openIssueId ? (
            <>
              {" "}
              <Link className="underline underline-offset-2" href={`/tasks/${routine.openIssueId}`}>
                Open task
              </Link>
            </>
          ) : null}
        </p>
      ) : null}
      {routine.items.length > 0 ? (
        <ul className="mt-2 text-sm text-muted-foreground">
          {routine.items.map((item) => (
            <li key={item.id}>{item.title}</li>
          ))}
        </ul>
      ) : null}
      {editing ? (
        <div className="mt-3">
          <RoutineForm
            busy={busy}
            initial={routine}
            onCancel={() => setEditing(false)}
            onSave={async (body) => {
              const result = await onChange({
                ...body,
                op: "save-routine",
                id: routine.id,
                areaId,
              });
              if (result) setEditing(false);
            }}
          />
        </div>
      ) : (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <Input
            aria-label="What you did"
            placeholder="Note, if you want one"
            value={note}
            onChange={(event) => setNote(event.target.value)}
          />
          <Button
            disabled={busy}
            size="sm"
            type="button"
            onClick={() => {
              void onChange({ op: "mark-done", id: routine.id, note }).then(() => setNote(""));
            }}
          >
            I did this
          </Button>
          <Button disabled={busy} size="sm" type="button" variant="ghost" onClick={() => setEditing(true)}>
            Edit
          </Button>
          <Button
            disabled={busy}
            size="sm"
            type="button"
            variant="ghost"
            onClick={() => void onChange({ op: "delete-routine", id: routine.id })}
          >
            Delete
          </Button>
        </div>
      )}
    </li>
  );
}

function RoutineForm({
  initial,
  busy,
  onSave,
  onCancel,
}: {
  readonly initial?: Routine;
  readonly busy: boolean;
  readonly onSave: (body: Record<string, unknown>) => Promise<void>;
  readonly onCancel: () => void;
}) {
  const [name, setName] = useState(initial?.name ?? "");
  const [cadence, setCadence] = useState(initial?.cadence ?? "monthly");
  const [weekday, setWeekday] = useState(String(initial?.weekday ?? 1));
  const [monthDay, setMonthDay] = useState(String(initial?.monthDay ?? 1));
  const [month, setMonth] = useState(String(initial?.month ?? 1));
  const [leadDays, setLeadDays] = useState(String(initial?.leadDays ?? 0));
  const [targetCount, setTargetCount] = useState(
    initial?.targetCount ? String(initial.targetCount) : "",
  );
  const [lines, setLines] = useState(
    initial?.items.map((item) => item.title).join("\n") ?? "",
  );

  return (
    <form
      className="flex flex-col gap-3 rounded-lg border p-4"
      onSubmit={(event) => {
        event.preventDefault();
        const items = lines
          .split("\n")
          .map((title) => title.trim())
          .filter(Boolean)
          .map((title) => {
            const existing = initial?.items.find((item) => item.title === title);
            return existing ? { id: existing.id, title } : { title };
          });
        void onSave({
          areaId: undefined,
          name,
          cadence,
          weekday: cadence === "weekly" ? Number(weekday) : null,
          monthDay: cadence === "weekly" || cadence === "daily" ? null : Number(monthDay),
          month: cadence === "quarterly" || cadence === "yearly" ? Number(month) : null,
          leadDays: Number(leadDays) || 0,
          targetCount: targetCount.trim() ? Number(targetCount) : null,
          items,
        });
      }}
    >
      <Input aria-label="Routine name" placeholder="Renew prescription" value={name} onChange={(event) => setName(event.target.value)} />
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="flex flex-col gap-1 text-xs text-muted-foreground">
          How often
          <select
            className="rounded-md border bg-background px-2 py-1.5 text-sm text-foreground"
            value={cadence}
            onChange={(event) => setCadence(event.target.value)}
          >
            <option value="weekly">Weekly</option>
            <option value="monthly">Monthly</option>
            <option value="quarterly">Every 3 months</option>
            <option value="yearly">Yearly</option>
            <option value="daily">Every day</option>
          </select>
        </label>
        {cadence === "weekly" ? (
          <label className="flex flex-col gap-1 text-xs text-muted-foreground">
            Day
            <select
              className="rounded-md border bg-background px-2 py-1.5 text-sm text-foreground"
              value={weekday}
              onChange={(event) => setWeekday(event.target.value)}
            >
              {WEEKDAYS.map((label, index) => (
                <option key={label} value={index}>
                  {label}
                </option>
              ))}
            </select>
          </label>
        ) : null}
        {cadence === "quarterly" || cadence === "yearly" ? (
          <label className="flex flex-col gap-1 text-xs text-muted-foreground">
            {cadence === "yearly" ? "Month" : "Starting month"}
            <select
              className="rounded-md border bg-background px-2 py-1.5 text-sm text-foreground"
              value={month}
              onChange={(event) => setMonth(event.target.value)}
            >
              {MONTHS.map((label, index) => (
                <option key={label} value={index + 1}>
                  {label}
                </option>
              ))}
            </select>
          </label>
        ) : null}
        {cadence !== "weekly" && cadence !== "daily" ? (
          <label className="flex flex-col gap-1 text-xs text-muted-foreground">
            Day of month
            <Input
              inputMode="numeric"
              value={monthDay}
              onChange={(event) => setMonthDay(event.target.value)}
            />
          </label>
        ) : null}
        <label className="flex flex-col gap-1 text-xs text-muted-foreground">
          Days ahead
          <Input
            inputMode="numeric"
            value={leadDays}
            onChange={(event) => setLeadDays(event.target.value)}
          />
        </label>
        <label className="flex flex-col gap-1 text-xs text-muted-foreground">
          Target count
          <Input
            inputMode="numeric"
            placeholder="Optional"
            value={targetCount}
            onChange={(event) => setTargetCount(event.target.value)}
          />
        </label>
      </div>
      <label className="flex flex-col gap-1 text-xs text-muted-foreground">
        Checklist, one step per line
        <textarea
          className="min-h-24 rounded-md border bg-background px-2 py-1.5 text-sm text-foreground"
          value={lines}
          onChange={(event) => setLines(event.target.value)}
        />
      </label>
      <div className="flex gap-2">
        <Button disabled={busy || !name.trim()} size="sm" type="submit">
          Save routine
        </Button>
        <Button disabled={busy} size="sm" type="button" variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

function TemplateDetail({
  template,
  busy,
  onChange,
  onStart,
}: {
  readonly template: TemplateRow;
  readonly busy: boolean;
  readonly onChange: (body: Record<string, unknown>) => Promise<unknown>;
  readonly onStart: () => Promise<string | null>;
}) {
  const [name, setName] = useState(template.name);
  const [lines, setLines] = useState(template.items.map((item) => item.title).join("\n"));
  const [started, setStarted] = useState<string | null>(null);

  useEffect(() => {
    setName(template.name);
    setLines(template.items.map((item) => item.title).join("\n"));
    setStarted(null);
  }, [template]);

  return (
    <form
      className="mx-auto flex max-w-2xl flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        const items = lines
          .split("\n")
          .map((title) => title.trim())
          .filter(Boolean)
          .map((title) => {
            const existing = template.items.find((item) => item.title === title);
            return existing ? { id: existing.id, title } : { title };
          });
        void onChange({ op: "save-template", id: template.id, name, items });
      }}
    >
      <h1 className="text-xl font-semibold tracking-tight">Template</h1>
      <p className="text-sm text-muted-foreground">
        Use this when the situation comes up. Starting it makes one task. Editing it later leaves a trip you already started alone.
      </p>
      <Input aria-label="Template name" value={name} onChange={(event) => setName(event.target.value)} />
      <textarea
        aria-label="Checklist"
        className="min-h-40 rounded-md border bg-background px-3 py-2 text-sm text-foreground"
        value={lines}
        onChange={(event) => setLines(event.target.value)}
      />
      <div className="flex flex-wrap gap-2">
        <Button disabled={busy || !name.trim()} size="sm" type="submit">
          Save template
        </Button>
        <Button
          disabled={busy}
          size="sm"
          type="button"
          variant="outline"
          onClick={() => {
            void onStart().then((issueId) => setStarted(issueId));
          }}
        >
          Start as task
        </Button>
        <Button
          disabled={busy}
          size="sm"
          type="button"
          variant="ghost"
          onClick={() => void onChange({ op: "delete-template", id: template.id })}
        >
          Delete
        </Button>
      </div>
      {started ? (
        <p className="text-sm">
          <Link className="underline underline-offset-2" href={`/tasks/${started}`}>
            Open the task
          </Link>
        </p>
      ) : null}
    </form>
  );
}
