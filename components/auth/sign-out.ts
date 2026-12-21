"use client";

import posthog from "posthog-js";

import { authClient } from "@/lib/auth-client";
import type { AuthMode } from "@/lib/chat/types";

export async function signOutOfPearl(authMode: AuthMode): Promise<void> {
  posthog.capture("user_signed_out");
  posthog.reset();
  if (authMode === "password") {
    const response = await fetch("/api/password-auth/logout", { method: "POST" });
    if (!response.ok) {
      throw new Error("Failed to sign out.");
    }
    return;
  }
  await authClient.signOut();
}
