"use client";

import { Suspense, useEffect, useState } from "react";
import { usePathname } from "next/navigation";

import { FirstRunFlow } from "@/components/onboarding/first-run-flow";

function FirstRunGateInner() {
  const pathname = usePathname();
  const [enabled, setEnabled] = useState(false);

  useEffect(() => {
    if (pathname !== "/" && pathname !== "") {
      setEnabled(false);
      return;
    }
    let cancelled = false;
    void (async () => {
      try {
        const res = await fetch("/api/chats?limit=1", { credentials: "include" });
        if (!res.ok || cancelled) return;
        const data = (await res.json()) as {
          chats?: unknown[];
          items?: unknown[];
        };
        const count =
          (Array.isArray(data.chats) ? data.chats.length : 0) ||
          (Array.isArray(data.items) ? data.items.length : 0);
        if (!cancelled) setEnabled(count === 0);
      } catch {
        if (!cancelled) setEnabled(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [pathname]);

  return <FirstRunFlow enabled={enabled} />;
}

/**
 * Shows first-run onboarding on the home chat route for signed-in users who
 * have not dismissed it. Presence of chats still allows dismiss forever.
 */
export function FirstRunGate() {
  return (
    <Suspense fallback={null}>
      <FirstRunGateInner />
    </Suspense>
  );
}
