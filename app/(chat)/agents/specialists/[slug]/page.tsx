import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { startBuiltinSpecialistChatAction } from "@/app/actions/chat";
import { SpecialistSessionRow } from "@/components/builtin-specialists/specialist-session-row";
import { SpecialistSettingsPanel } from "@/components/builtin-specialists/specialist-settings-panel";
import {
  builtinSpecialistBySlug,
  isBuiltinSpecialistSlug,
} from "@/lib/builtin-specialists/catalog";
import { listChatsPageByUser } from "@/lib/db/queries";
import { ensureUserForPrincipal } from "@/lib/db/issues";
import { getServerViewer } from "@/lib/session";
import { getSetupStatus } from "@/lib/setup";

export const instant = false;

export async function generateMetadata({
  params,
}: {
  readonly params: Promise<{ readonly slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const specialist = builtinSpecialistBySlug(slug);
  return { title: specialist ? specialist.label : "Specialist" };
}

export default async function SpecialistSessionsPage({
  params,
}: {
  readonly params: Promise<{ readonly slug: string }>;
}) {
  const { slug } = await params;
  if (!isBuiltinSpecialistSlug(slug)) notFound();
  const specialist = builtinSpecialistBySlug(slug)!;

  const setup = await getSetupStatus();
  const viewer = await getServerViewer(setup);

  if (!viewer || setup.storageMode !== "database") {
    return (
      <div className="flex min-h-0 flex-1 flex-col">
        <div className="h-full overflow-y-auto px-4 pt-14 pb-8">
          <p className="mx-auto max-w-3xl rounded-lg border bg-card p-4 text-sm text-muted-foreground">
            Sign in with durable storage configured to open specialist sessions.
          </p>
        </div>
      </div>
    );
  }

  await ensureUserForPrincipal({
    principalId: viewer.id,
    attributes: { name: viewer.name, email: viewer.email },
  });

  const page = await listChatsPageByUser(viewer.id, null, {
    builtinSpecialistKey: specialist.slug,
  });

  const startNewChat = startBuiltinSpecialistChatAction.bind(
    null,
    specialist.slug,
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="h-full overflow-y-auto px-4 pt-14 pb-8">
        <div className="mx-auto flex w-full max-w-3xl flex-col gap-6">
          <header className="flex flex-col gap-2">
            <Link
              href="/agents"
              className="text-xs text-muted-foreground hover:text-foreground"
            >
              ← Agents
            </Link>
            <h1 className="text-lg font-semibold">{specialist.label}</h1>
            <p className="text-sm text-muted-foreground">
              {specialist.description}
            </p>
          </header>

          <form action={startNewChat}>
            <button
              type="submit"
              className="rounded-lg border bg-card px-3 py-2 text-sm font-medium hover:bg-muted/40"
            >
              New chat with {specialist.label}
            </button>
          </form>

          <SpecialistSettingsPanel
            slug={specialist.slug}
            label={specialist.label}
          />

          <section className="flex flex-col gap-3">
            <h2 className="text-sm font-semibold">
              {specialist.label} sessions
            </h2>
            {page.items.length === 0 ? (
              <p className="rounded-lg border bg-card px-3 py-4 text-sm text-muted-foreground">
                No chats yet. Start one to talk with {specialist.label}.
              </p>
            ) : (
              <ul className="divide-y rounded-lg border bg-card">
                {page.items.map((row) => (
                  <SpecialistSessionRow
                    key={row.id}
                    chatId={row.id}
                    title={row.title}
                    updatedAt={row.updatedAt}
                    specialistLabel={specialist.label}
                  />
                ))}
              </ul>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
