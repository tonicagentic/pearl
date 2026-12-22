"use client";

import { useMemo, useState } from "react";

type Preview = {
  readonly label: string;
  readonly group: string;
  readonly email: {
    readonly id: string;
    readonly subject: string;
    readonly preheader: string;
    readonly category: string;
    readonly topic: string | null;
    readonly html: string;
    readonly text: string;
  };
};

export function EmailPreviewGallery({
  previews,
}: {
  readonly previews: readonly Preview[];
}) {
  const [selectedId, setSelectedId] = useState(
    previews[0] ? `${previews[0].email.id}:${previews[0].label}` : "",
  );
  const [format, setFormat] = useState<"html" | "text">("html");
  const [viewport, setViewport] = useState<"desktop" | "mobile">("desktop");
  const [surrounding, setSurrounding] = useState<"light" | "dark">("light");
  const selected =
    previews.find(
      (preview) => `${preview.email.id}:${preview.label}` === selectedId,
    ) ?? previews[0];
  const groups = useMemo(
    () => [...new Set(previews.map((preview) => preview.group))],
    [previews],
  );

  if (!selected) return null;

  return (
    <div className="grid min-h-screen grid-cols-[280px_minmax(0,1fr)] bg-muted/50">
      <aside className="border-r bg-background p-5">
        <div className="sticky top-5">
          <p className="text-xs font-semibold tracking-[0.16em] text-muted-foreground uppercase">
            Pearl
          </p>
          <h1 className="mt-2 text-xl font-semibold tracking-tight">
            Email previews
          </h1>
          <p className="mt-2 text-sm text-muted-foreground">
            {previews.length} realistic template states
          </p>
          <nav className="mt-7 max-h-[calc(100vh-150px)] space-y-6 overflow-y-auto pr-2">
            {groups.map((group) => (
              <section key={group}>
                <h2 className="mb-2 text-xs font-medium text-muted-foreground">
                  {group}
                </h2>
                <div className="space-y-1">
                  {previews
                    .filter((preview) => preview.group === group)
                    .map((preview) => (
                      <button
                        key={`${preview.email.id}-${preview.label}`}
                        type="button"
                        onClick={() =>
                          setSelectedId(
                            `${preview.email.id}:${preview.label}`,
                          )
                        }
                        className={`w-full rounded-md px-3 py-2 text-left text-sm transition-colors ${
                          `${preview.email.id}:${preview.label}` === selectedId
                            ? "bg-foreground text-background"
                            : "hover:bg-muted"
                        }`}
                      >
                        {preview.label}
                      </button>
                    ))}
                </div>
              </section>
            ))}
          </nav>
        </div>
      </aside>

      <main className="min-w-0 p-6 lg:p-10">
        <div className="mx-auto max-w-6xl">
          <header className="flex flex-wrap items-start justify-between gap-5">
            <div>
              <p className="text-sm text-muted-foreground">{selected.group}</p>
              <h2 className="mt-1 text-2xl font-semibold tracking-tight">
                {selected.label}
              </h2>
            </div>
            <div className="flex flex-wrap gap-2 text-sm">
              <Control
                label="HTML"
                active={format === "html"}
                onClick={() => setFormat("html")}
              />
              <Control
                label="Plain text"
                active={format === "text"}
                onClick={() => setFormat("text")}
              />
              <Control
                label="Desktop"
                active={viewport === "desktop"}
                onClick={() => setViewport("desktop")}
              />
              <Control
                label="Mobile"
                active={viewport === "mobile"}
                onClick={() => setViewport("mobile")}
              />
              <Control
                label={surrounding === "light" ? "Light inbox" : "Dark inbox"}
                active={surrounding === "dark"}
                onClick={() =>
                  setSurrounding((value) =>
                    value === "light" ? "dark" : "light",
                  )
                }
              />
              <a
                href={`/dev/email-previews/${encodeURIComponent(selected.email.id)}`}
                target="_blank"
                rel="noreferrer"
                className="rounded-md border bg-background px-3 py-2 hover:bg-muted"
              >
                Open alone
              </a>
            </div>
          </header>

          <dl className="mt-6 grid gap-px overflow-hidden rounded-xl border bg-border sm:grid-cols-2">
            <Metadata label="Subject" value={selected.email.subject} />
            <Metadata label="Preheader" value={selected.email.preheader} />
            <Metadata
              label="From"
              value="Pearl <noreply@pearl.diy>"
            />
            <Metadata
              label="Reply-To"
              value="support@pearl.diy"
            />
            <Metadata label="Category" value={selected.email.category} />
            <Metadata
              label="Topic"
              value={selected.email.topic ?? "Transactional"}
            />
          </dl>

          <div
            className={`mt-8 overflow-auto transition-colors ${
              surrounding === "dark" ? "bg-[#171717] p-5" : "bg-transparent"
            }`}
          >
            <div
              className="mx-auto overflow-hidden bg-white transition-[width]"
              style={{ width: viewport === "mobile" ? 390 : "100%" }}
            >
              {format === "html" ? (
                <iframe
                  title={selected.label}
                  srcDoc={selected.email.html.replace(
                    "https://pearl.diy/pearl-email-lockup.png",
                    "/pearl-email-lockup.png",
                  )}
                  sandbox=""
                  className="h-[820px] w-full border-0 bg-white"
                />
              ) : (
                <pre className="min-h-[700px] whitespace-pre-wrap p-8 font-mono text-sm leading-6 text-neutral-900">
                  {selected.email.text}
                </pre>
              )}
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}

function Control({
  label,
  active,
  onClick,
}: {
  readonly label: string;
  readonly active: boolean;
  readonly onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`rounded-md border px-3 py-2 ${
        active
          ? "border-foreground bg-foreground text-background"
          : "bg-background hover:bg-muted"
      }`}
    >
      {label}
    </button>
  );
}

function Metadata({
  label,
  value,
}: {
  readonly label: string;
  readonly value: string;
}) {
  return (
    <div className="bg-background p-4">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="mt-1 break-words text-sm">{value}</dd>
    </div>
  );
}
