import type { Metadata } from "next";
import Link from "next/link";
import { SparklesIcon } from "@/components/ui/icons";
import { Suspense } from "react";

import { BUILTIN_SPECIALISTS } from "@/lib/builtin-specialists/catalog";
import { getServerViewer } from "@/lib/session";
import { getSetupStatus } from "@/lib/setup";

export const metadata: Metadata = {
  title: "Agents" };

export default function AgentsPage() {
  return (
 <div className="flex min-h-0 flex-1 flex-col">
 <div className="h-full overflow-y-auto px-4 pt-14 pb-8">
 <div className="mx-auto flex w-full max-w-3xl flex-col gap-8">
          <header>
 <h1 className="text-lg font-semibold">Agents</h1>
 <p className="text-sm text-muted-foreground">
              Pearl specialists for focused work. Connected agents under
              Settings are separate.
            </p>
          </header>
          <Suspense
            fallback={
 <p className="text-sm text-muted-foreground">Loading agents…</p>
            }
          >
            <ResolvedAgents />
          </Suspense>
        </div>
      </div>
    </div>
  );
}

async function ResolvedAgents() {
  const setup = await getSetupStatus();
  const viewer = await getServerViewer(setup);

  if (!viewer || setup.storageMode !== "database") {
    return (
 <p className="rounded-lg border bg-card p-4 text-sm text-muted-foreground">
        Sign in with durable storage configured to manage agents.
      </p>
    );
  }

  return (
    <>
 <section className="flex flex-col gap-3">
 <h2 className="text-sm font-semibold">Pearl specialists</h2>
 <p className="text-sm text-muted-foreground">
          Built-in roles with many chats each — open a specialist to see its
          sessions or start a new one.
        </p>
 <ul className="divide-y rounded-lg border bg-card">
          {BUILTIN_SPECIALISTS.map((row) => (
            <li key={row.slug}>
              <Link
                className="flex items-center justify-between gap-3 px-3 py-3 hover:bg-muted/40"
                href={`/agents/specialists/${row.slug}`}
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  <SparklesIcon className="size-4 shrink-0 text-muted-foreground" />
                  <div className="min-w-0">
                    <div className="truncate text-sm font-medium">
                      {row.label}
                    </div>
                    <div className="line-clamp-2 text-xs text-muted-foreground">
                      {row.description}
                    </div>
                  </div>
                </div>
                <span className="text-xs text-muted-foreground">Open</span>
              </Link>
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}
