"use client";

import { useCallback, useEffect, useState } from "react";

import { Button } from "@/components/ui/button";

type ChecklistItem = {
  readonly id: string;
  readonly title: string;
  readonly notes: string | null;
  readonly checkedAt: string | null;
};

type TemplateOption = {
  readonly id: string;
  readonly name: string;
};

async function readJson<T>(response: Response): Promise<T & { error?: string }> {
  return (await response.json().catch(() => ({}))) as T & { error?: string };
}

/** Checklist copied onto a task, plus a way to apply a template. */
export function TaskChecklist({ issueId }: { readonly issueId: string }) {
  const [items, setItems] = useState<readonly ChecklistItem[] | null>(null);
  const [templates, setTemplates] = useState<readonly TemplateOption[]>([]);
  const [templateId, setTemplateId] = useState("");
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [checklistResponse, workspaceResponse] = await Promise.all([
      fetch(`/api/responsibilities?checklist=${encodeURIComponent(issueId)}`),
      fetch("/api/responsibilities"),
    ]);
    const checklist = await readJson<{ items?: ChecklistItem[] }>(checklistResponse);
    if (!checklistResponse.ok) throw new Error(checklist.error ?? "Could not load the checklist.");
    const workspace = await readJson<{ templates?: TemplateOption[] }>(workspaceResponse);
    setItems(checklist.items ?? []);
    setTemplates(workspace.templates ?? []);
  }, [issueId]);

  useEffect(() => {
    void load().catch((cause: unknown) => {
      setError(cause instanceof Error ? cause.message : "Could not load the checklist.");
    });
  }, [load]);

  if (error) {
    return <p className="text-sm text-destructive">{error}</p>;
  }
  if (!items) return null;
  if (items.length === 0 && templates.length === 0) return null;

  return (
    <div className="flex flex-col gap-3 rounded-lg border bg-card p-4">
      <p className="text-sm font-medium">Checklist</p>
      {items.length > 0 ? (
        <ul className="flex flex-col gap-2">
          {items.map((item) => (
            <li key={item.id}>
              <label className="flex items-start gap-2 text-sm">
                <input
                  checked={item.checkedAt !== null}
                  className="mt-1"
                  type="checkbox"
                  onChange={(event) => {
                    const checked = event.target.checked;
                    setItems((current) =>
                      (current ?? []).map((row) =>
                        row.id === item.id
                          ? { ...row, checkedAt: checked ? new Date().toISOString() : null }
                          : row,
                      ),
                    );
                    void fetch("/api/responsibilities", {
                      method: "POST",
                      headers: { "content-type": "application/json" },
                      body: JSON.stringify({
                        op: "check-item",
                        issueId,
                        itemId: item.id,
                        checked,
                      }),
                    }).then(async (response) => {
                      if (!response.ok) {
                        const payload = await readJson(response);
                        setError(payload.error ?? "Could not update the checklist.");
                        await load();
                      }
                    });
                  }}
                />
                <span className={item.checkedAt ? "text-muted-foreground line-through" : ""}>
                  {item.title}
                </span>
              </label>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted-foreground">No checklist on this task yet.</p>
      )}
      {templates.length > 0 ? (
        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Checklist template"
            className="rounded-md border bg-background px-2 py-1.5 text-sm"
            value={templateId}
            onChange={(event) => setTemplateId(event.target.value)}
          >
            <option value="">Add a template</option>
            {templates.map((template) => (
              <option key={template.id} value={template.id}>
                {template.name}
              </option>
            ))}
          </select>
          <Button
            disabled={!templateId}
            size="sm"
            type="button"
            variant="outline"
            onClick={() => {
              void fetch("/api/responsibilities", {
                method: "POST",
                headers: { "content-type": "application/json" },
                body: JSON.stringify({
                  op: "apply-template",
                  id: templateId,
                  issueId,
                }),
              }).then(async (response) => {
                const payload = await readJson<{ items?: ChecklistItem[] }>(response);
                if (!response.ok) {
                  setError(payload.error ?? "Could not add the template.");
                  return;
                }
                setItems(payload.items ?? []);
                setTemplateId("");
              });
            }}
          >
            Add checklist
          </Button>
        </div>
      ) : null}
    </div>
  );
}
