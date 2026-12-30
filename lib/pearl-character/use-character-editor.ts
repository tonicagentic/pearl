import { useEffect, useRef, useState } from "react";

import { colors, defaultCharacter, type Character } from "./config";
import type { PearlCharacterState } from "./sync";

export const categories = ["Color", "Accessories", "Personality"] as const;
export type Category = (typeof categories)[number];
export const compactCategory: Record<Category, string> = {
  Color: "Color",
  Accessories: "Extras",
  Personality: "Motion",
};
export const colorNames = Object.keys(colors) as Character["color"][];
export const motionHint = "Changes how Pearl moves and reacts, not how Pearl answers.";

export function label(value: string) {
  if (value === "cowboy") return "Cowboy hat";
  return value.charAt(0).toUpperCase() + value.slice(1).replaceAll("-", " ");
}

export type EditorActions = {
  onSave: () => void;
  onCancel: () => void;
  onboarding?: boolean;
  pending?: boolean;
  progressError?: string | null;
};

/** Mount keyed by account seed. Only a deliberate edit detaches from the live value. */
export function useCharacterEditor(source: PearlCharacterState, actions: EditorActions) {
  const [edits, setEdits] = useState<Character | null>(null);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  const draft = edits ?? source.character;
  const busy = saving || !!actions.pending;
  // Never edit a fallback shown while loading or after a failed initial read.
  // A failed write may also set source.error; keep that draft editable.
  const unavailable = !edits && (source.loading || !!source.error);
  const update = (patch: Partial<Character>) => {
    if (unavailable || busy) return;
    setEdits((current) => ({ ...(current ?? source.character), ...patch }));
  };

  async function submit() {
    if (busy || unavailable || source.loading) return;
    setEdits(draft);
    setSaving(true);
    setFailed(false);
    const ok = await source.save(draft).catch(() => false);
    // Settings may have been dismissed using the system back gesture.
    if (!mounted.current) return;
    setSaving(false);
    if (ok) actions.onSave();
    else setFailed(true);
  }

  return {
    draft,
    update,
    reset: () => update(defaultCharacter),
    submit,
    busy,
    unavailable,
    saveDisabled: busy || unavailable || source.loading,
    error: failed
      ? source.error || "Couldn’t save Pearl. Try again."
      : actions.progressError,
  };
}
