"use client";

import { useChatShell } from "@/app/_components/chat-shell-context";
import { jobComposerHref } from "@/lib/chat/job-starters";
import { unstable_useComposerInput } from "@assistant-ui/react";
import { useRouter } from "next/navigation";
import { type FC } from "react";

const CHAT_STARTERS: readonly {
  readonly id: string;
  readonly title: string;
  readonly body: string;
  readonly kind: "job" | "prefill";
  readonly prefill?: string;
}[] = [
  {
    id: "job",
    title: "Start a job",
    body: "Run multi-step research or recurring tasks. Pearl keeps going after you leave the chat.",
    kind: "job",
  },
  {
    id: "research",
    title: "Research a topic",
    body: "Compare options with sources and notes.",
    kind: "prefill",
    prefill: "Research ",
  },
  {
    id: "draft",
    title: "Draft or edit",
    body: "Write an email, plan, or summary.",
    kind: "prefill",
    prefill: "Help me draft ",
  },
];

function greeting(name: string | null | undefined): string {
  const hour = new Date().getHours();
  const base = hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
  const first = name?.trim().split(/\s+/)[0];
  return first ? `${base}, ${first}` : base;
}

/** Empty-thread greeting and starters, in place of generic prompt chips. */
export const ThreadSuggestedPrompts: FC = () => {
  const router = useRouter();
  const { setText } = unstable_useComposerInput();
  const { viewer } = useChatShell();

  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-6 py-8">
      <div className="text-center">
        <h1 className="text-2xl font-medium tracking-tight">{greeting(viewer?.name)}</h1>
        <p className="mt-1 text-sm text-muted-foreground">What can I help you with?</p>
      </div>
      <div className="grid w-full max-w-xl gap-2">
        {CHAT_STARTERS.map((starter) => (
          <button
            className="rounded-lg border bg-card px-4 py-3 text-left transition-colors hover:bg-muted/40"
            key={starter.id}
            onClick={() => {
              if (starter.kind === "job") {
                router.push(jobComposerHref());
                return;
              }
              if (starter.prefill) {
                setText(starter.prefill);
                document.querySelector<HTMLTextAreaElement>(".aui-composer-input")?.focus();
              }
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
