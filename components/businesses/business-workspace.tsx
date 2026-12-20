"use client";

import { useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { WorkspaceTabs } from "@/components/projects/workspace-tabs";

type BusinessWorkspaceData = {
  readonly primary: {
    id: string;
    name: string;
    taxClass: string;
    formationState: string | null;
    legalName: string | null;
    dba: string | null;
    instructions: string | null;
  };
  readonly members: ReadonlyArray<{
    id: string;
    name: string;
    taxClass: string;
    formationState: string | null;
  }>;
  readonly setupItems: ReadonlyArray<{
    id: string;
    entityId: string;
    category: string;
    title: string;
    status: string;
    notes: string | null;
  }>;
  readonly obligations: ReadonlyArray<{
    id: string;
    entityId: string;
    title: string;
    kind: string;
    jurisdiction: string;
    dueDate: string;
    status: string;
    proofDocumentId: string | null;
  }>;
  readonly foreignRegistrations: ReadonlyArray<{
    id: string;
    jurisdiction: string;
    status: string;
    registrationNumber: string | null;
  }>;
  readonly domains: ReadonlyArray<{
    id: string;
    hostname: string;
    registrar: string | null;
    expiresOn: string | null;
  }>;
  readonly mailboxes: ReadonlyArray<{
    id: string;
    address: string;
    provider: string | null;
  }>;
  readonly contactForms: ReadonlyArray<{
    id: string;
    name: string;
    pageUrl: string | null;
    provider: string | null;
  }>;
  readonly complianceAccounts: ReadonlyArray<{
    id: string;
    label: string;
    kind: string;
    portalUrl: string | null;
    hasUsername: boolean;
    hasPassword: boolean;
  }>;
  readonly documents: ReadonlyArray<{
    id: string;
    title: string;
    pathname: string;
    sensitivity: string;
    updatedAt: string | Date;
  }>;
  readonly chats: ReadonlyArray<{
    id: string;
    title: string;
    updatedAt: string;
  }>;
  readonly accounts: ReadonlyArray<{
    id: string;
    name: string;
    type: string;
    balance: string | number;
    currency: string;
    entityId: string;
  }>;
};

const TABS = [
  { id: "overview", label: "Overview" },
  { id: "calendar", label: "Calendar" },
  { id: "related", label: "Related" },
  { id: "setup", label: "Setup" },
  { id: "web", label: "Web" },
  { id: "compliance", label: "Compliance" },
  { id: "documents", label: "Documents" },
  { id: "chats", label: "Chats" },
] as const;

type TabId = (typeof TABS)[number]["id"];

function isTab(value: string | null): value is TabId {
  return TABS.some((tab) => tab.id === value);
}

export function BusinessWorkspace({
  initial,
}: {
  readonly initial: BusinessWorkspaceData;
}) {
  const [workspace, setWorkspace] = useState(initial);
  const [instructions, setInstructions] = useState(initial.primary.instructions ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const params = useSearchParams();
  const router = useRouter();
  const tabParam = params.get("tab");
  const active: TabId = isTab(tabParam) ? tabParam : "overview";

  const byEntity = useMemo(() => {
    const map = new Map<string, typeof workspace.setupItems>();
    for (const row of workspace.setupItems) {
      const list = map.get(row.entityId) ?? [];
      map.set(row.entityId, [...list, row]);
    }
    return map;
  }, [workspace.setupItems]);

  const setTab = (tab: TabId) => {
    const next = new URLSearchParams(params.toString());
    next.set("tab", tab);
    router.replace(`?${next.toString()}`);
  };

  const patchHub = async (body: Record<string, unknown>) => {
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(`/api/businesses/${workspace.primary.id}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      const payload = (await response.json().catch(() => null)) as
        | (BusinessWorkspaceData & { error?: string })
        | null;
      if (!response.ok) {
        throw new Error(payload?.error ?? `Request failed (${response.status})`);
      }
      setWorkspace(payload as BusinessWorkspaceData);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save changes.");
    } finally {
      setBusy(false);
    }
  };

  const setupDone = workspace.setupItems.filter((row) => row.status === "done").length;

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-4 pt-14 pb-8">
      <header className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h1 className="text-lg font-semibold">{workspace.primary.name}</h1>
          <p className="text-sm text-muted-foreground">
            Group hub for setup, compliance, web assets, and hub-scoped chats.
          </p>
        </div>
        <div className="text-xs text-muted-foreground">
          {setupDone}/{workspace.setupItems.length} setup items complete
        </div>
      </header>

      <WorkspaceTabs
        tabs={TABS}
        value={active}
        onChange={(id) => {
          if (isTab(id)) setTab(id);
        }}
      />

      {error ? <p className="text-sm text-destructive">{error}</p> : null}

      {active === "overview" ? (
        <section className="grid gap-4 md:grid-cols-2">
          <div className="rounded-lg border bg-card p-3">
            <h2 className="text-sm font-medium">Profile</h2>
            <div className="mt-2 grid gap-2">
              <Input
                value={workspace.primary.name}
                onChange={(event) =>
                  setWorkspace((prev) => ({
                    ...prev,
                    primary: { ...prev.primary, name: event.target.value },
                  }))
                }
              />
              <Input
                value={workspace.primary.formationState ?? ""}
                placeholder="Formation state"
                onChange={(event) =>
                  setWorkspace((prev) => ({
                    ...prev,
                    primary: { ...prev.primary, formationState: event.target.value || null },
                  }))
                }
              />
              <Textarea
                value={instructions}
                placeholder="Business context for hub chats"
                onChange={(event) => setInstructions(event.target.value)}
              />
              <Button
                disabled={busy}
                onClick={() =>
                  void patchHub({
                    profile: {
                      name: workspace.primary.name,
                      formationState: workspace.primary.formationState,
                      instructions,
                    },
                  })
                }
                size="sm"
                type="button"
              >
                Save profile
              </Button>
            </div>
          </div>
          <div className="rounded-lg border bg-card p-3">
            <h2 className="text-sm font-medium">Shared accounts</h2>
            <ul className="mt-2 space-y-2 text-sm">
              {workspace.accounts.length === 0 ? (
                <li className="text-muted-foreground">No linked accounts in this hub yet.</li>
              ) : (
                workspace.accounts.map((row) => (
                  <li key={row.id} className="rounded border px-2 py-1.5">
                    <div className="font-medium">{row.name}</div>
                    <div className="text-xs text-muted-foreground">
                      {row.type} · {String(row.balance)} {row.currency}
                    </div>
                  </li>
                ))
              )}
            </ul>
          </div>
        </section>
      ) : null}

      {active === "calendar" ? (
        <section className="rounded-lg border bg-card">
          <div className="border-b px-3 py-2 text-sm font-medium">Upcoming responsibilities</div>
          <ul className="divide-y">
            {workspace.obligations.map((row) => (
              <li key={row.id} className="flex items-center justify-between gap-3 px-3 py-2">
                <div className="min-w-0">
                  <div className="truncate text-sm font-medium">{row.title}</div>
                  <div className="text-xs text-muted-foreground">
                    {row.jurisdiction} · due {row.dueDate} · {row.status}
                  </div>
                </div>
                <Button
                  size="sm"
                  type="button"
                  variant={row.status === "filed" ? "secondary" : "default"}
                  onClick={() =>
                    void patchHub({
                      resource: "obligation",
                      payload: {
                        id: row.id,
                        status: row.status === "filed" ? "upcoming" : "filed",
                        title: row.title,
                        kind: row.kind,
                        jurisdiction: row.jurisdiction,
                        dueDate: row.dueDate,
                        recurrence: "annual",
                        proofDocumentId: row.proofDocumentId,
                      },
                    })
                  }
                >
                  {row.status === "filed" ? "Re-open" : "Mark filed"}
                </Button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {active === "related" ? (
        <section className="grid gap-4 md:grid-cols-2">
          <div className="rounded-lg border bg-card p-3">
            <h2 className="text-sm font-medium">Related entities</h2>
            <ul className="mt-2 space-y-2 text-sm">
              {workspace.members.map((row) => (
                <li key={row.id} className="rounded border px-2 py-1.5">
                  <div className="font-medium">{row.name}</div>
                  <div className="text-xs text-muted-foreground">
                    {row.taxClass}{row.formationState ? ` · ${row.formationState}` : ""}
                  </div>
                </li>
              ))}
            </ul>
          </div>
          <div className="rounded-lg border bg-card p-3">
            <h2 className="text-sm font-medium">Foreign registrations</h2>
            <ul className="mt-2 space-y-2 text-sm">
              {workspace.foreignRegistrations.length === 0 ? (
                <li className="text-muted-foreground">No foreign registrations yet.</li>
              ) : workspace.foreignRegistrations.map((row) => (
                <li key={row.id} className="rounded border px-2 py-1.5">
                  <div className="font-medium">{row.jurisdiction}</div>
                  <div className="text-xs text-muted-foreground">
                    {row.status}{row.registrationNumber ? ` · #${row.registrationNumber}` : ""}
                  </div>
                </li>
              ))}
            </ul>
          </div>
        </section>
      ) : null}

      {active === "setup" ? (
        <section className="space-y-3">
          {workspace.members.map((entity) => (
            <div key={entity.id} className="rounded-lg border bg-card">
              <div className="border-b px-3 py-2 text-sm font-medium">{entity.name}</div>
              <ul className="divide-y">
                {(byEntity.get(entity.id) ?? []).map((row) => (
                  <li key={row.id} className="flex items-center justify-between gap-3 px-3 py-2">
                    <div>
                      <div className="text-sm">{row.title}</div>
                      <div className="text-xs text-muted-foreground">{row.category}</div>
                    </div>
                    <Button
                      size="sm"
                      variant={row.status === "done" ? "secondary" : "default"}
                      onClick={() =>
                        void patchHub({
                          resource: "setup_item",
                          payload: {
                            id: row.id,
                            status: row.status === "done" ? "in_progress" : "done",
                            notes: row.notes,
                          },
                        })
                      }
                    >
                      {row.status === "done" ? "Done" : "Mark done"}
                    </Button>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </section>
      ) : null}

      {active === "web" ? (
        <section className="grid gap-4 md:grid-cols-3">
          <div className="rounded-lg border bg-card p-3">
            <h2 className="text-sm font-medium">Domains</h2>
            <ul className="mt-2 space-y-1 text-sm">
              {workspace.domains.map((row) => (
                <li key={row.id}>{row.hostname}</li>
              ))}
            </ul>
          </div>
          <div className="rounded-lg border bg-card p-3">
            <h2 className="text-sm font-medium">Email</h2>
            <ul className="mt-2 space-y-1 text-sm">
              {workspace.mailboxes.map((row) => (
                <li key={row.id}>{row.address}</li>
              ))}
            </ul>
          </div>
          <div className="rounded-lg border bg-card p-3">
            <h2 className="text-sm font-medium">Contact forms</h2>
            <ul className="mt-2 space-y-1 text-sm">
              {workspace.contactForms.map((row) => (
                <li key={row.id}>{row.name}</li>
              ))}
            </ul>
          </div>
        </section>
      ) : null}

      {active === "compliance" ? (
        <section className="rounded-lg border bg-card">
          <div className="border-b px-3 py-2 text-sm font-medium">Compliance accounts</div>
          <ul className="divide-y">
            {workspace.complianceAccounts.map((row) => (
              <li key={row.id} className="px-3 py-2">
                <div className="text-sm font-medium">{row.label}</div>
                <div className="text-xs text-muted-foreground">
                  {row.kind}
                  {row.portalUrl ? ` · ${row.portalUrl}` : ""}
                  {row.hasUsername ? " · username saved" : ""}
                  {row.hasPassword ? " · password saved" : ""}
                </div>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {active === "documents" ? (
        <section className="rounded-lg border bg-card">
          <div className="border-b px-3 py-2 text-sm font-medium">Secure documents</div>
          <ul className="divide-y">
            {workspace.documents.map((row) => (
              <li key={row.id} className="px-3 py-2 text-sm">
                <div className="font-medium">{row.title}</div>
                <div className="text-xs text-muted-foreground">
                  {row.sensitivity} · {row.pathname}
                </div>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {active === "chats" ? (
        <section className="rounded-lg border bg-card">
          <div className="flex items-center justify-between border-b px-3 py-2">
            <span className="text-sm font-medium">Hub chats</span>
            <Button
              size="sm"
              type="button"
              onClick={async () => {
                try {
                  const response = await fetch("/api/chats", {
                    method: "POST",
                    headers: { "content-type": "application/json" },
                    body: JSON.stringify({ businessEntityId: workspace.primary.id }),
                  });
                  const payload = (await response.json()) as { chat?: { id: string }; error?: string };
                  if (!response.ok || !payload.chat?.id) {
                    throw new Error(payload.error ?? "Could not create chat.");
                  }
                  router.push(`/chat/${payload.chat.id}`);
                } catch (cause) {
                  setError(cause instanceof Error ? cause.message : "Could not create hub chat.");
                }
              }}
            >
              New chat
            </Button>
          </div>
          <ul className="divide-y">
            {workspace.chats.length === 0 ? (
              <li className="px-3 py-3 text-sm text-muted-foreground">No chats linked yet.</li>
            ) : (
              workspace.chats.map((row) => (
                <li key={row.id} className="px-3 py-2 text-sm">
                  <a className="hover:underline" href={`/chat/${row.id}`}>
                    {row.title}
                  </a>
                </li>
              ))
            )}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
