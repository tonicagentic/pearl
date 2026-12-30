"use client";

import { Tabs } from "radix-ui";
import { useEffect, useRef, useState } from "react";

import { PearlCharacter } from "@/components/pearl-character/pearl-character";
import { usePearlCharacter } from "@/components/pearl-character/provider";
import { Button } from "@/components/ui/button";
import { CheckIcon } from "@/components/ui/icons";
import {
  colors, headwear, personalities, type Character,
} from "@/lib/pearl-character/config";
import {
  categories, colorNames, compactCategory, label, motionHint,
  useCharacterEditor, type EditorActions,
} from "@/lib/pearl-character/use-character-editor";
import { cn } from "@/lib/utils";

function Preview({ draft }: { draft: Character }) {
  const frame = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState(0);
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      setSize(Math.floor(Math.min(width, height)));
    });
    observer.observe(frame.current!);
    return () => observer.disconnect();
  }, []);

  return (
    <div className="shrink-0 text-center">
      <div className="grid h-[min(32dvh,17rem)] place-items-center" ref={frame}>
        {size > 0 && <PearlCharacter character={draft} size={size} interactive />}
      </div>
      <p className="text-sm text-muted-foreground">Drag to turn · Tap to react</p>
    </div>
  );
}

function Choices<T extends string>({
  title, values, selected, select,
}: {
  title: string;
  values: readonly T[];
  selected: T;
  select: (value: T) => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-2" role="group" aria-label={title}>
      {values.map((value) => (
        <Button
          key={value}
          type="button"
          aria-pressed={value === selected}
          className="h-10 rounded-full px-3.5"
          variant={value === selected ? "default" : "outline"}
          onClick={() => select(value)}
        >
          {label(value)}
        </Button>
      ))}
    </div>
  );
}

export function CharacterEditor(actions: EditorActions) {
  const source = usePearlCharacter();
  return <Editor key={source.seed} source={source} {...actions} />;
}

function Editor({
  source, ...actions
}: EditorActions & { source: ReturnType<typeof usePearlCharacter> }) {
  const { draft, update, reset, submit, busy, unavailable, saveDisabled, error } =
    useCharacterEditor(source, actions);

  return (
    <div className="flex min-h-0 flex-col gap-4">
      {unavailable ? (
        <div className="grid min-h-40 place-content-center justify-items-center gap-2 text-sm">
          {source.loading ? <p role="status">Loading Pearl…</p> : (
            <>
              <p role="alert">{source.error}</p>
              <Button type="button" variant="outline" onClick={source.refresh}>Try again</Button>
            </>
          )}
        </div>
      ) : (
        <>
          <Preview draft={draft} />
          <fieldset disabled={busy} className="h-60 min-h-40 min-w-0">
            <Tabs.Root defaultValue="Color" className="flex h-full min-h-0 flex-col">
              <Tabs.List
                aria-label="Customize Pearl"
                className="flex shrink-0 gap-1 overflow-x-auto rounded-xl bg-muted p-1"
              >
                {categories.map((name) => (
                  <Tabs.Trigger
                    key={name}
                    value={name}
                    aria-label={name}
                    className="min-h-11 flex-1 cursor-pointer rounded-lg px-1 text-[13px] font-medium text-muted-foreground outline-offset-[-2px] hover:text-foreground data-[state=active]:bg-background data-[state=active]:text-foreground data-[state=active]:shadow-sm sm:px-3 sm:text-sm"
                  >
                    <span className="sm:hidden">{compactCategory[name]}</span>
                    <span className="hidden sm:inline">{name}</span>
                  </Tabs.Trigger>
                ))}
              </Tabs.List>
              <div className="min-h-0 overflow-y-auto overscroll-contain px-1 py-5">
                <Tabs.Content value="Color" className="space-y-3 text-center">
                  <div className="mx-auto grid max-w-[26rem] grid-cols-6 justify-items-center gap-2 sm:gap-4">
                    {colorNames.map((color) => (
                      <button
                        type="button"
                        key={color}
                        aria-label={label(color)}
                        title={label(color)}
                        aria-pressed={color === draft.color}
                        onClick={() => update({ color })}
                        className={cn(
                          "grid aspect-square w-full max-w-14 cursor-pointer place-items-center rounded-full border border-black/5 transition-transform enabled:hover:scale-105",
                          color === draft.color && "ring-2 ring-foreground ring-offset-3 ring-offset-background",
                        )}
                        style={{ backgroundColor: colors[color] }}
                      >
                        {color === draft.color && <CheckIcon className="size-5 text-zinc-900" />}
                      </button>
                    ))}
                  </div>
                  <p className="text-sm font-medium">{label(draft.color)}</p>
                </Tabs.Content>
                <Tabs.Content value="Accessories" className="grid gap-3 text-sm sm:grid-cols-[auto_1fr] sm:items-center sm:gap-x-5">
                  <span className="font-medium">Headwear</span>
                  <Choices title="Headwear" values={headwear} selected={draft.headwear} select={(value) => update({ headwear: value })} />
                  <span className="font-medium">Glasses</span>
                  <Choices title="Glasses" values={["none", "round"] as const} selected={draft.glasses ? "round" : "none"} select={(value) => update({ glasses: value === "round" })} />
                </Tabs.Content>
                <Tabs.Content value="Personality" className="flex flex-col items-center gap-3">
                  <Choices title="Personality" values={personalities} selected={draft.personality} select={(personality) => update({ personality })} />
                  <p className="text-center text-sm text-muted-foreground">{motionHint}</p>
                </Tabs.Content>
              </div>
            </Tabs.Root>
          </fieldset>
        </>
      )}
      {error && <p className="text-center text-sm text-destructive" role="alert">{error}</p>}
      <div className="flex items-center justify-end gap-1 border-t pt-4 sm:gap-2">
        <Button className="mr-auto" variant="ghost" type="button" disabled={busy || unavailable} onClick={reset}>Reset</Button>
        <Button variant="ghost" type="button" disabled={busy} onClick={actions.onCancel}>
          {actions.onboarding ? "Skip" : "Cancel"}
        </Button>
        <Button className="min-w-24" type="button" disabled={saveDisabled} onClick={() => void submit()}>
          {busy ? "Saving…" : actions.onboarding ? "Continue" : "Save"}
        </Button>
      </div>
    </div>
  );
}
