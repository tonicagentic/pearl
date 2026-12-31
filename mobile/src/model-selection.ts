// Client-side store for the composer model picker (mobile mirror of
// app/_components/model-selection.ts).
//
// Persistence helpers live in `model-preferences.ts`.
//
// The selection travels through this small external store: the picker renders
// and sets it, and the chat screen reads it at send time, attaching it as
// ephemeral clientContext ({ eveModelSelection: "<key>" }), which the agent's
// step.started model resolver parses (agent/model-selection.ts). Values are
// picker keys, not gateway ids — the agent-side allowlist is the only path
// from a client-supplied string to a model id.

export interface ComposerModel {
  /** Picker key sent to the agent; validated against agent-side allowlist. */
  key: string;
  label: string;
  /** Shown under the label as “by {company}”. */
  company: string;
  /** When true, the picker shows an Open Weight tag. */
  openWeight?: boolean;
}

export interface ComposerModelSection {
  id: string;
  title: string;
  description?: string;
  models: readonly ComposerModel[];
}

export const COMPOSER_MODEL_SECTIONS: readonly ComposerModelSection[] = [
  {
    id: "auto",
    title: "Auto",
    description:
      "GPT 6.2 Sol at max effort for conversation, planning, and hard work. GPT 6 Luna for tightly scoped lookups, drafts, and spec'd coding.",
    models: [{ key: "auto", label: "Auto", company: "Pearl" }],
  },
  {
    id: "daily-driver",
    title: "Daily Driver",
    models: [
      { key: "gpt-6.2-sol", label: "GPT 6.2 Sol", company: "OpenAI" },
      { key: "gpt-6-luna", label: "GPT 6 Luna", company: "OpenAI" },
      {
        key: "claude-sonnet-5.5",
        label: "Claude Sonnet 5.5",
        company: "Anthropic",
      },
      {
        key: "inkling-2-mini",
        label: "Inkling 2 Mini",
        company: "Thinking Machines",
      },
      {
        key: "inkling-2-small",
        label: "Inkling 2 Small",
        company: "Thinking Machines",
      },
      {
        key: "glm-5.3-flash",
        label: "GLM 5.3 Flash",
        company: "Z.ai",
        openWeight: true,
      },
      {
        key: "deepseek-v4.1-flash",
        label: "DeepSeek V4.1 Flash",
        company: "DeepSeek",
        openWeight: true,
      },
      {
        key: "muse-spark-open",
        label: "Muse Spark Open",
        company: "Meta",
        openWeight: true,
      },
      { key: "grok-4.7", label: "Grok 4.7", company: "xAI" },
    ],
  },
  {
    id: "frontier",
    title: "Frontier",
    description:
      "Frontier coding, long-running agents, and advanced computer use.",
    models: [
      { key: "gpt-6.3-astra", label: "GPT 6.3 Astra", company: "OpenAI" },
      {
        key: "gemini-4-neon-high",
        label: "Gemini 4 Neon High",
        company: "Google",
      },
      {
        key: "claude-opus-5.5",
        label: "Claude Opus 5.5",
        company: "Anthropic",
      },
      { key: "gemini-4-argon", label: "Gemini 4 Argon", company: "Google" },
      { key: "muse-wonder-1.0", label: "Muse Wonder 1.0", company: "Meta" },
    ],
  },
];

export const COMPOSER_MODELS: readonly ComposerModel[] =
  COMPOSER_MODEL_SECTIONS.flatMap((section) => section.models);

export const DEFAULT_MODEL_KEY = "auto";

// Image models are a second radio group — selecting one must not replace the
// chat model. Keys match agent/model-selection.ts.
export const IMAGE_MODEL_SECTION: ComposerModelSection = {
  id: "image",
  title: "Image",
  description: "Used by generate_image for pictorial graphics.",
  models: [
    { key: "grok-imagine-2", label: "Grok Imagine 2.0", company: "xAI" },
    { key: "muse-image", label: "Muse Image 1.0", company: "Meta" },
    { key: "mai-image", label: "MAI Image 2.6", company: "Microsoft" },
  ],
};

export const IMAGE_MODELS: readonly ComposerModel[] = IMAGE_MODEL_SECTION.models;

export const DEFAULT_IMAGE_MODEL_KEY = IMAGE_MODELS[0].key;

// Vector models are a third radio group for generate_svg. Keys match
// agent/model-selection.ts. Selecting one must not replace chat or image.
export const VECTOR_MODEL_SECTION: ComposerModelSection = {
  id: "vector",
  title: "Vector",
  description: "Used by generate_svg for logos, icons, and vector art.",
  models: [
    { key: "arrow-2", label: "Arrow 2", company: "QuiverAI" },
    { key: "arrow-2-telos", label: "Arrow 2 Telos", company: "QuiverAI" },
  ],
};

export const VECTOR_MODELS: readonly ComposerModel[] =
  VECTOR_MODEL_SECTION.models;

export const DEFAULT_VECTOR_MODEL_KEY = VECTOR_MODELS[0].key;

// A missing choice displays Auto but leaves the server's adaptive default active.
let selectedKey: string | undefined;
let selectionRevision = 0;
let saveSelection: ((key: string) => Promise<void>) | undefined;
const listeners = new Set<() => void>();

export function configureModelSelectionPersistence(save: (key: string) => Promise<void>): void {
  saveSelection = save;
}

export async function restoreModelSelection(load: () => Promise<string | null>): Promise<void> {
  const revision = selectionRevision;
  const saved = await load();
  // A user's in-flight choice always wins over a slower storage read.
  if (revision !== selectionRevision || !saved || !COMPOSER_MODELS.some((model) => model.key === saved)) return;
  if (selectedKey === saved) return;
  selectedKey = saved;
  for (const listener of listeners) listener();
}

export function getModelSelection(): string {
  return selectedKey ?? DEFAULT_MODEL_KEY;
}

export function setModelSelection(key: string): Promise<void> {
  if (!COMPOSER_MODELS.some((model) => model.key === key)) return Promise.resolve();
  selectionRevision++;
  if (key === selectedKey) return saveSelection?.(key) ?? Promise.resolve();
  selectedKey = key;
  for (const listener of listeners) listener();
  return saveSelection?.(key) ?? Promise.resolve();
}

export function subscribeModelSelection(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

let selectedImageKey = DEFAULT_IMAGE_MODEL_KEY;
let imageSelectionRevision = 0;
let saveImageSelection: ((key: string) => Promise<void>) | undefined;
const imageListeners = new Set<() => void>();

export function configureImageModelSelectionPersistence(
  save: (key: string) => Promise<void>,
): void {
  saveImageSelection = save;
}

export async function restoreImageModelSelection(
  load: () => Promise<string | null>,
): Promise<void> {
  const revision = imageSelectionRevision;
  const saved = await load();
  if (
    revision !== imageSelectionRevision ||
    !saved ||
    !IMAGE_MODELS.some((model) => model.key === saved)
  ) {
    return;
  }
  if (selectedImageKey === saved) return;
  selectedImageKey = saved;
  for (const listener of imageListeners) listener();
}

export function getImageModelSelection(): string {
  return selectedImageKey;
}

export function setImageModelSelection(key: string): Promise<void> {
  if (!IMAGE_MODELS.some((model) => model.key === key)) {
    return Promise.resolve();
  }
  imageSelectionRevision++;
  if (key === selectedImageKey) {
    return saveImageSelection?.(key) ?? Promise.resolve();
  }
  selectedImageKey = key;
  for (const listener of imageListeners) listener();
  return saveImageSelection?.(key) ?? Promise.resolve();
}

export function subscribeImageModelSelection(
  listener: () => void,
): () => void {
  imageListeners.add(listener);
  return () => {
    imageListeners.delete(listener);
  };
}

let selectedVectorKey = DEFAULT_VECTOR_MODEL_KEY;
let vectorSelectionRevision = 0;
let saveVectorSelection: ((key: string) => Promise<void>) | undefined;
const vectorListeners = new Set<() => void>();

export function configureVectorModelSelectionPersistence(
  save: (key: string) => Promise<void>,
): void {
  saveVectorSelection = save;
}

export async function restoreVectorModelSelection(
  load: () => Promise<string | null>,
): Promise<void> {
  const revision = vectorSelectionRevision;
  const saved = await load();
  if (
    revision !== vectorSelectionRevision ||
    !saved ||
    !VECTOR_MODELS.some((model) => model.key === saved)
  ) {
    return;
  }
  if (selectedVectorKey === saved) return;
  selectedVectorKey = saved;
  for (const listener of vectorListeners) listener();
}

export function getVectorModelSelection(): string {
  return selectedVectorKey;
}

export function setVectorModelSelection(key: string): Promise<void> {
  if (!VECTOR_MODELS.some((model) => model.key === key)) {
    return Promise.resolve();
  }
  vectorSelectionRevision++;
  if (key === selectedVectorKey) {
    return saveVectorSelection?.(key) ?? Promise.resolve();
  }
  selectedVectorKey = key;
  for (const listener of vectorListeners) listener();
  return saveVectorSelection?.(key) ?? Promise.resolve();
}

export function subscribeVectorModelSelection(
  listener: () => void,
): () => void {
  vectorListeners.add(listener);
  return () => {
    vectorListeners.delete(listener);
  };
}

/**
 * Thinking level: an optional client-pinned reasoning effort. Unset means
 * Pearl chooses per turn (Auto). Sent as eveThinkingLevel clientContext; the
 * agent allowlists low / medium / high (agent/model-selection.ts).
 */
export type ThinkingLevel = "low" | "medium" | "high";

export const THINKING_LEVELS: readonly {
  key: ThinkingLevel;
  label: string;
}[] = [
  { key: "low", label: "Low" },
  { key: "medium", label: "Medium" },
  { key: "high", label: "High" },
];

let selectedThinkingLevel: ThinkingLevel | undefined;
let thinkingLevelRevision = 0;
let saveThinkingLevelPref: ((level: string) => Promise<void>) | undefined;
const thinkingLevelListeners = new Set<() => void>();

export function configureThinkingLevelPersistence(
  save: (level: string) => Promise<void>,
): void {
  saveThinkingLevelPref = save;
}

export async function restoreThinkingLevel(
  load: () => Promise<string | null>,
): Promise<void> {
  const revision = thinkingLevelRevision;
  const saved = await load();
  if (revision !== thinkingLevelRevision || !saved) return;
  if (!THINKING_LEVELS.some((level) => level.key === saved)) return;
  const level = saved as ThinkingLevel;
  if (selectedThinkingLevel === level) return;
  selectedThinkingLevel = level;
  for (const listener of thinkingLevelListeners) listener();
}

export function getThinkingLevel(): ThinkingLevel | undefined {
  return selectedThinkingLevel;
}

export function setThinkingLevel(
  level: ThinkingLevel | undefined,
): Promise<void> {
  thinkingLevelRevision++;
  // Persist "auto" for the cleared state so a restore cannot revive a level.
  const persisted = level ?? "auto";
  if (level === selectedThinkingLevel) {
    return saveThinkingLevelPref?.(persisted) ?? Promise.resolve();
  }
  selectedThinkingLevel = level;
  for (const listener of thinkingLevelListeners) listener();
  return saveThinkingLevelPref?.(persisted) ?? Promise.resolve();
}

export function subscribeThinkingLevel(listener: () => void): () => void {
  thinkingLevelListeners.add(listener);
  return () => {
    thinkingLevelListeners.delete(listener);
  };
}

/** Ephemeral clientContext markers for chat + image + vector model pickers. */
export function modelClientContext(): Record<string, string> {
  return {
    ...(selectedKey ? { eveModelSelection: selectedKey } : {}),
    ...(selectedThinkingLevel
      ? { eveThinkingLevel: selectedThinkingLevel }
      : {}),
    eveImageModelSelection: getImageModelSelection(),
    eveVectorModelSelection: getVectorModelSelection(),
  };
}
