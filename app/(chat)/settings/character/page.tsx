"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";

import { useChatShell } from "@/app/_components/chat-shell-context";
import { CharacterEditor } from "@/components/pearl-character/character-editor";
import { Button } from "@/components/ui/button";

export default function CharacterPage() {
  const router = useRouter();
  const { viewer, requestSignIn } = useChatShell();
  const close = () => router.replace("/settings");

  return (
    <div className="min-h-0 flex-1 overflow-y-auto px-4 pt-14 pb-6">
      <div className="mx-auto flex h-full max-w-xl flex-col gap-4">
        <header className="space-y-2">
          <Link className="text-sm text-muted-foreground hover:underline" href="/settings">
            Settings
          </Link>
          <h1 className="text-2xl font-semibold tracking-tight">Customize Pearl</h1>
        </header>
        {viewer && !viewer.isAnonymous ? (
          <CharacterEditor onSave={close} onCancel={close} />
        ) : (
          <Button className="self-start" type="button" onClick={() => requestSignIn()}>
            Sign in to customize Pearl
          </Button>
        )}
      </div>
    </div>
  );
}
