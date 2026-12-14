"use client";

import { WifiIcon, WifiOffIcon } from "@/components/ui/icons";
import { useEffect, useRef, useState } from "react";

/**
 * Calm top-center connectivity pill for web when the browser loses network,
 * plus a brief "Back online" confirmation when connectivity returns.
 */
export function WebOfflineBanner() {
  const [offline, setOffline] = useState(false);
  const [reconnected, setReconnected] = useState(false);
  const wasOfflineRef = useRef(false);

  useEffect(() => {
    const sync = () => {
      const nextOffline =
        typeof navigator !== "undefined" && navigator.onLine === false;
      if (nextOffline) {
        wasOfflineRef.current = true;
        setOffline(true);
        setReconnected(false);
      } else {
        setOffline(false);
        if (wasOfflineRef.current) {
          wasOfflineRef.current = false;
          setReconnected(true);
        }
      }
    };

    sync();
    window.addEventListener("offline", sync);
    window.addEventListener("online", sync);
    return () => {
      window.removeEventListener("offline", sync);
      window.removeEventListener("online", sync);
    };
  }, []);

  useEffect(() => {
    if (!reconnected) return;
    const timer = setTimeout(() => setReconnected(false), 3000);
    return () => clearTimeout(timer);
  }, [reconnected]);

  if (!offline && !reconnected) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="pointer-events-none fixed inset-x-0 top-3 z-50 flex justify-center px-4"
    >
      <div className="inline-flex items-center gap-2 rounded-full border border-border bg-card/95 px-3.5 py-1.5 text-xs font-medium text-foreground shadow-md backdrop-blur">
        {offline ? (
          <>
            <WifiOffIcon className="size-3.5 text-amber-500" />
            <span>You’re offline — changes will wait until you reconnect</span>
          </>
        ) : (
          <>
            <WifiIcon className="size-3.5 text-emerald-500" />
            <span>Back online</span>
          </>
        )}
      </div>
    </div>
  );
}
