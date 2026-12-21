"use client";

import { useEffect } from "react";
import posthog from "posthog-js";

import { authClient } from "@/lib/auth-client";

export function PostHogIdentify() {
  const { data } = authClient.useSession();
  const userId = data?.user?.id;

  useEffect(() => {
    if (!userId) return;
    posthog.identify(userId);
    try {
      const key = `pearl.ph.signed_in.${userId}`;
      if (!sessionStorage.getItem(key)) {
        sessionStorage.setItem(key, "1");
        posthog.capture("user_signed_in");
      }
    } catch {
      posthog.capture("user_signed_in");
    }
  }, [userId]);

  return null;
}
