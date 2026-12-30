"use client";

import { Suspense } from "react";
import { usePathname } from "next/navigation";

import { useChatShell } from "@/app/_components/chat-shell-context";
import { FirstRunFlow } from "@/components/onboarding/first-run-flow";
import { useWebOnboarding } from "@/components/onboarding/onboarding-store";

function FirstRunGateInner() {
  const pathname = usePathname();
  const { viewer } = useChatShell();
  const accountId = viewer?.isAnonymous ? null : viewer?.id;
  const { state } = useWebOnboarding(accountId);
  const onHome = pathname === "/" || pathname === "";
  return (
    <FirstRunFlow
      key={accountId}
      accountId={accountId}
      enabled={onHome && state?.status === "pending"}
    />
  );
}

/**
 * Shows the account-scoped first-run flow on the home chat route.
 */
export function FirstRunGate() {
  return (
    <Suspense fallback={null}>
      <FirstRunGateInner />
    </Suspense>
  );
}
