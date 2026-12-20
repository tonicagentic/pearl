"use client";

import { useAui, useAuiState } from "@assistant-ui/react";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  connectionPromptsForParts,
  type QuickConnectionPrompt,
} from "@/lib/chat/connection-prompt";

export function ConnectionCards() {
  const parts = useAuiState((s) =>
    s.message.isLast && s.message.status?.type === "complete" &&
    !s.thread.isDisabled && !s.thread.isRunning && !s.thread.isLoading
      ? s.message.parts : null,
  );
  return parts && connectionPromptsForParts(parts).map((prompt) => (
    <ConnectionCard key={prompt.provider} prompt={prompt} />
  ));
}

function ConnectionCard({ prompt }: { prompt: QuickConnectionPrompt }) {
  const aui = useAui();
  const [opening, setOpening] = useState(false);
  const [opened, setOpened] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [autoResumed, setAutoResumed] = useState(false);

  useEffect(() => {
    if (autoResumed || typeof window === "undefined") return;
    const url = new URL(window.location.href);
    if (
      url.searchParams.get("oauthResume") !== "1" ||
      url.searchParams.get("oauthConnected") !== prompt.provider
    ) {
      return;
    }
    if (aui.thread.getState().isRunning) return;
    setAutoResumed(true);
    aui.thread.append(prompt.resumePrompt);
    url.searchParams.delete("oauthResume");
    url.searchParams.delete("oauthConnected");
    window.history.replaceState(
      null,
      "",
      `${url.pathname}${url.search}${url.hash}`,
    );
  }, [aui, autoResumed, prompt.provider, prompt.resumePrompt]);

  async function connect() {
    if (!prompt.authorizeEndpoint || opening) return;
    // Reserve a tab within the click gesture, keeping this chat in place.
    const tab = window.open("about:blank", "_blank");
    if (!tab) {
      setError("Allow pop-ups or use Settings to connect.");
      return;
    }
    tab.opener = null;
    setOpening(true);
    setError(null);
    const returnPath = `${window.location.pathname}${window.location.search}${window.location.hash}`;
    try {
      const response = await fetch(prompt.authorizeEndpoint, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          ...(prompt.connectionId ? { id: prompt.connectionId } : {}),
          returnPath,
        }),
      });
      if (!response.ok) throw new Error();
      const url = new URL((await response.json()).url);
      if (url.protocol !== "https:" || url.username || url.password || tab.closed) {
        throw new Error();
      }
      tab.location.replace(url.href);
      setOpened(true);
    } catch {
      tab.close();
      setError(`Couldn’t open ${prompt.label}. Try again or use Settings.`);
    } finally {
      setOpening(false);
    }
  }

  const apple = prompt.provider.startsWith("apple_");
  return (
    <div className="rounded-xl border p-3 text-sm">
      <p className="text-muted-foreground">
        {apple ? `Enable sync in ${prompt.settingsLabel}, then continue here.`
          : opened ? `Finish connecting ${prompt.label} in the other tab, then continue here.`
          : `Connect ${prompt.label} to continue this request.`}
      </p>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        {prompt.authorizeEndpoint && (
          <Button type="button" size="sm" disabled={opening} onClick={connect}>
            {opening ? "Opening…" : `Connect ${prompt.label}`}
          </Button>
        )}
        {!apple && (
          <Button asChild size="sm" variant={prompt.authorizeEndpoint ? "ghost" : "default"}>
            <a href={prompt.settingsPath} target="_blank" rel="noopener noreferrer">
              {prompt.authorizeEndpoint ? "Settings" : "Open Finances"}
            </a>
          </Button>
        )}
        <Button type="button" size="sm" variant="outline" disabled={opening}
          onClick={() => aui.thread.append(prompt.resumePrompt)}>
          I’ve connected, continue
        </Button>
      </div>
      {error && <p role="alert" className="text-destructive mt-2">{error}</p>}
    </div>
  );
}
