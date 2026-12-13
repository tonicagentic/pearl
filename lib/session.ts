import { headers } from "next/headers";
import { cache } from "react";
import { auth } from "@/lib/auth";
import type { SetupStatus, Viewer } from "@/lib/chat/types";
import { getPasswordSessionFromHeaders } from "@/lib/password-auth";
import { getSetupStatus } from "@/lib/setup";

const PASSWORD_VIEWER: Viewer = {
  email: "local@eve.dev",
  id: "eve-chat-user",
  image: null,
  name: "eve user",
};

export const getServerViewer = cache(
  async (
    setupStatus?: SetupStatus,
    /**
     * Prefer the Route Handler's `request.headers` when available. Mobile sends a
     * Bearer token; nested server-action `headers()` calls can miss it.
     */
    incomingHeaders?: Headers,
  ): Promise<Viewer | null> => {
    const status = setupStatus ?? (await getSetupStatus());

    if (!status.appReady) {
      return null;
    }

    const requestHeaders = incomingHeaders ?? (await headers());

    if (status.authMode === "local-dev") {
      return PASSWORD_VIEWER;
    }

    if (status.authMode === "password") {
      return getPasswordSessionFromHeaders(requestHeaders)
        ? PASSWORD_VIEWER
        : null;
    }

    if (status.authMode !== "vercel" && status.authMode !== "email") {
      return null;
    }

    try {
      const session = await auth.api.getSession({
        headers: requestHeaders,
      });

      if (!session?.user) {
        return null;
      }

      return {
        email: session.user.email,
        id: session.user.id,
        image: session.user.image ?? null,
        isAnonymous: Boolean(
          (session.user as { readonly isAnonymous?: boolean }).isAnonymous,
        ),
        name: session.user.name,
      };
    } catch {
      return null;
    }
  },
);
