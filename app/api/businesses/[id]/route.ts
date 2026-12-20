import {
  deleteBusinessResource,
  linkBusinessMembers,
  loadBusinessHub,
  updateBusinessProfile,
  upsertBusinessResource,
} from "@/lib/business/hubs";
import { withUserDb } from "@/lib/finance/db";
import { isPearlSession, requirePearlSession } from "@/lib/finance/session";

type RouteContext = { params: Promise<{ id: string }> };

export async function GET(request: Request, context: RouteContext) {
  const session = await requirePearlSession(request);
  if (!isPearlSession(session)) return session;
  return withUserDb(session.user.id, async () => {
    const { id } = await context.params;
    const hub = await loadBusinessHub(id);
    if (!hub) return Response.json({ error: "Business hub not found." }, { status: 404 });
    return Response.json(hub);
  });
}

export async function PATCH(request: Request, context: RouteContext) {
  const session = await requirePearlSession(request);
  if (!isPearlSession(session)) return session;
  return withUserDb(session.user.id, async () => {
    const { id } = await context.params;
    const body = ((await request.json().catch(() => null)) ?? {}) as {
      profile?: {
        name?: string;
        taxClass?: string;
        notes?: string | null;
        legalName?: string | null;
        dba?: string | null;
        formationState?: string | null;
        formationDate?: string | null;
        lifecycleStatus?: string;
        instructions?: string | null;
        stateRegistrationNumber?: string | null;
        einLast4?: string | null;
      };
      member?: {
        memberEntityId: string;
        role?: string;
        notes?: string | null;
      };
      resource?: "setup_item" | "obligation" | "foreign_registration" | "domain" | "mailbox" | "contact_form" | "compliance_account" | "document" | "payee";
      payload?: Record<string, unknown>;
    };

    if (body.profile) {
      const updated = await updateBusinessProfile(id, body.profile);
      if (!updated) return Response.json({ error: "Business hub not found." }, { status: 404 });
    }
    if (body.member?.memberEntityId) {
      await linkBusinessMembers(
        id,
        body.member.memberEntityId,
        body.member.role ?? "sister",
        body.member.notes ?? null,
      );
    }
    if (body.resource && body.payload) {
      const result = await upsertBusinessResource(id, body.resource, body.payload);
      if (!result) {
        return Response.json({ error: "Could not update resource." }, { status: 400 });
      }
    }
    const hub = await loadBusinessHub(id);
    if (!hub) return Response.json({ error: "Business hub not found." }, { status: 404 });
    return Response.json(hub);
  });
}

export async function DELETE(request: Request, context: RouteContext) {
  const session = await requirePearlSession(request);
  if (!isPearlSession(session)) return session;
  return withUserDb(session.user.id, async () => {
    const { id } = await context.params;
    const body = ((await request.json().catch(() => null)) ?? {}) as {
      resource?: "obligation" | "foreign_registration" | "domain" | "mailbox" | "contact_form" | "compliance_account" | "document" | "payee";
      resourceId?: string;
    };
    if (!body.resource || !body.resourceId) {
      return Response.json({ error: "resource and resourceId are required." }, { status: 400 });
    }
    const deleted = await deleteBusinessResource(body.resource, body.resourceId);
    if (!deleted) return Response.json({ error: "Resource not found." }, { status: 404 });
    const hub = await loadBusinessHub(id);
    if (!hub) return Response.json({ error: "Business hub not found." }, { status: 404 });
    return Response.json(hub);
  });
}
