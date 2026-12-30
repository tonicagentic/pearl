"use client";

import { useChatShell } from "@/app/_components/chat-shell-context";
import { useWebOnboarding } from "@/components/onboarding/onboarding-store";
import { PearlCharacter } from "@/components/pearl-character/pearl-character";
import { EMPTY_STATE_PROMPTS } from "@/lib/chat/empty-state-prompts";
import { rankOnboardingPrompts } from "@/lib/onboarding/catalog";
import { unstable_useComposerInput } from "@assistant-ui/react";
import { type FC } from "react";
import posthog from "posthog-js";

function greeting(name: string | null | undefined): string {
  const hour = new Date().getHours();
  const base = hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
  const first = name?.trim().split(/\s+/)[0];
  return first ? `${base}, ${first}` : base;
}

/** Empty-thread greeting and starters, in place of generic prompt chips. */
export const ThreadSuggestedPrompts: FC<{ showPearl: boolean }> = ({ showPearl }) => {
  const { setText } = unstable_useComposerInput();
  const { viewer } = useChatShell();
  const { state: onboarding } = useWebOnboarding(
    viewer?.isAnonymous ? null : viewer?.id,
  );
  const starters = rankOnboardingPrompts(
    EMPTY_STATE_PROMPTS,
    onboarding?.focusIds ?? [],
  );

  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-6 py-8">
      <div className="text-center">
        {showPearl && (
          <div className="mb-3 flex justify-center">
            <PearlCharacter size={72} interactive />
          </div>
        )}
        <h1 className="text-2xl font-medium tracking-tight">{greeting(viewer?.name)}</h1>
        <p className="mt-1 text-sm text-muted-foreground">What can I help you with?</p>
      </div>
      <div className="grid w-full max-w-xl gap-2">
        {starters.map((starter) => (
          <button
            className="rounded-lg border bg-card px-4 py-3 text-left transition-colors hover:bg-muted/40"
            key={starter.id}
            onClick={() => {
              posthog.capture("onboarding_first_prompt_selected", {
                platform: "web",
                version: onboarding?.version ?? 1,
                prompt_id: starter.id,
              });
              setText(starter.prompt);
              document.querySelector<HTMLTextAreaElement>(".aui-composer-input")?.focus();
            }}
            type="button"
          >
            <span className="block text-sm font-medium">{starter.title}</span>
            <span className="mt-0.5 block text-sm text-muted-foreground">{starter.body}</span>
          </button>
        ))}
      </div>
    </div>
  );
};
