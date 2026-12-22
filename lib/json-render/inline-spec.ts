import {
  applySpecPatch,
  createMixedStreamParser,
  type JsonPatch,
  type Spec,
} from "@json-render/core";
import { mediaItems } from "./sourced-media.ts";

export type InlineTextSegment = {
  readonly type: "text";
  readonly text: string;
};

export type InlineSpecSegment = {
  readonly type: "spec";
  readonly spec: Spec;
};

export type InlineSpecPendingSegment = {
  readonly type: "spec-pending";
};

export type InlineSegment =
  | InlineTextSegment
  | InlineSpecSegment
  | InlineSpecPendingSegment;

/** Keep the same first Markdown child (and reveal cursor) when a fence arrives. */
export function inlineSegments(text: string, running: boolean): readonly InlineSegment[] {
  if (!text.includes("```") && !text.includes("{") && !(running && text.endsWith("`"))) {
    return [{ type: "text", text }];
  }
  // Always use the parser's filtered text, even for interrupted fences with
  // no /root and for split openers that aren't yet a recognizable spec.
  const { segments } = parseInlineSpec(text, { complete: !running });
  return segments.flatMap<InlineSegment>((segment) => {
    if (segment.type !== "spec") return [segment];
    const { elements, root } = segment.spec;
    const card = elements[root];
    // Don't mount an empty card between the /root and first child patches.
    const emptyCard = card?.type === "Card" && !card.props?.title && !card.props?.description &&
      !(Array.isArray(card.children) && card.children.some((id) => elements[id]));
    if (!card || emptyCard) return running ? [{ type: "spec-pending" }] : [];
    return [segment];
  });
}

export function segmentRevealKey(revealKey: string, index: number): string {
  return index === 0 ? revealKey : `${revealKey}:${index}`;
}

// Only the outermost surface of a decision needs a frame. Informational cards
// and linked photos share the conversation's background.
const actionComponents = new Set([
  "Button", "CreateEvent", "GoalDefinition", "Booking", "EmailMessage",
  "EmailList", "EmailDraft", "EmailBatch", "PhotoEditSettings",
  "MusicProdSettings", "ChessBoard",
]);

export function hasCardActions(spec: Spec): boolean {
  return Object.values(spec.elements).some((element) =>
    element && (actionComponents.has(element.type) || Boolean(element.on?.press)),
  );
}

export type InlineSpecParseResult = {
  /** Ordered layout: prose slices interspersed with compiled or pending specs. */
  readonly segments: readonly InlineSegment[];
  /** First compiled spec (kept for single-spec callers), or null when none. */
  readonly spec: Spec | null;
  readonly hasSpec: boolean;
  /** True while a spec fence or patch block is streaming before `/root` resolves. */
  readonly specPending: boolean;
  /** All prose joined for copy/share (no JSONL). */
  readonly prose: string;
};

export type ParseInlineSpecOptions = {
  /**
   * When false, buffer trailing fence/patch fragments while flushing normal
   * prose lines eagerly so the final sentence does not lag while streaming.
   * Default true (settled messages).
   */
  readonly complete?: boolean;
};

function emptySpec(): Spec {
  return { root: "", elements: {} };
}

function appendTextLine(current: string, line: string): string {
  if (!current) return line;
  return `${current}\n${line}`;
}

function looksLikePendingSpecLine(line: string): boolean {
  const trimmed = line.trimStart();
  if (!trimmed) return false;
  if (/^`{1,3}(?:s(?:p(?:e(?:c)?)?)?)?$/i.test(trimmed)) return true;
  if (/^```spec\b/i.test(trimmed)) return true;
  if (/^\{\s*(?:"(?:o(?:p)?)?)?$/.test(trimmed) || /^\{\s*"op"/.test(trimmed)) return true;
  return false;
}

function isSpecOpenFence(line: string): boolean {
  return /^```spec\s*$/i.test(line.trim());
}

function isFenceClose(line: string): boolean {
  return /^```\s*$/.test(line.trim());
}

function tryParsePatchLine(line: string): JsonPatch | null {
  const trimmed = line.trim();
  if (!trimmed.startsWith("{") || !trimmed.endsWith("}")) return null;
  try {
    const parsed = JSON.parse(trimmed) as Record<string, unknown>;
    if (
      parsed &&
      typeof parsed === "object" &&
      typeof parsed.op === "string" &&
      typeof parsed.path === "string"
    ) {
      return parsed as unknown as JsonPatch;
    }
  } catch {
    return null;
  }
  return null;
}

/**
 * Split assistant text into ordered prose and one or more json-render specs.
 *
 * Supports:
 * - Multiple fenced ` ```spec ` blocks in a single reply
 * - Bare JSONL patch runs between prose paragraphs
 * - Pending card placeholder (`specPending` / `spec-pending`) before `/root`
 *   lands so raw JSONL never flashes as a markdown code block while streaming
 * - Eager streaming of normal trailing prose lines when `complete: false`
 */
export function parseInlineSpec(
  text: string,
  options: ParseInlineSpecOptions = {},
): InlineSpecParseResult {
  const complete = options.complete !== false;
  const rawLines = text.split("\n");
  const hasTrailingPartial = !complete && rawLines.length > 0;
  const completeLines = hasTrailingPartial ? rawLines.slice(0, -1) : rawLines;
  const trailingLine = hasTrailingPartial ? (rawLines[rawLines.length - 1] ?? "") : "";

  const segments: InlineSegment[] = [];
  let currentText = "";
  let inSpecFence = false;
  let inOtherCodeFence = false;
  let activeSpec: Spec | null = null;
  let activePatchCount = 0;
  let specPending = false;

  const flushText = () => {
    if (currentText.length === 0) return;
    segments.push({ type: "text", text: currentText });
    currentText = "";
  };

  const finalizeActiveSpec = () => {
    if (!activeSpec) return;
    if (activePatchCount > 0 && Boolean(activeSpec.root)) {
      segments.push({ type: "spec", spec: activeSpec });
    } else if (!complete && (inSpecFence || activePatchCount > 0)) {
      specPending = true;
      segments.push({ type: "spec-pending" });
    }
    activeSpec = null;
    activePatchCount = 0;
  };

  // Fallback parser for nested/mixed lines inside spec fences.
  const applyLineViaCore = (line: string, target: Spec): boolean => {
    let applied = false;
    const parser = createMixedStreamParser({
      onText() {},
      onPatch(patch) {
        applySpecPatch(target, patch);
        applied = true;
      },
    });
    parser.push(line);
    parser.flush();
    return applied;
  };

  for (const line of completeLines) {
    const trimmed = line.trim();

    if (inSpecFence) {
      if (isFenceClose(trimmed)) {
        inSpecFence = false;
        finalizeActiveSpec();
        continue;
      }
      if (!activeSpec) activeSpec = emptySpec();
      const patch = tryParsePatchLine(line);
      if (patch) {
        applySpecPatch(activeSpec, patch);
        activePatchCount += 1;
      } else if (applyLineViaCore(line, activeSpec)) {
        activePatchCount += 1;
      }
      continue;
    }

    if (inOtherCodeFence) {
      currentText = appendTextLine(currentText, line);
      if (isFenceClose(trimmed)) {
        inOtherCodeFence = false;
      }
      continue;
    }

    if (isSpecOpenFence(trimmed)) {
      finalizeActiveSpec();
      flushText();
      inSpecFence = true;
      activeSpec = emptySpec();
      activePatchCount = 0;
      continue;
    }

    if (trimmed.startsWith("```")) {
      finalizeActiveSpec();
      inOtherCodeFence = true;
      currentText = appendTextLine(currentText, line);
      continue;
    }

    // Bare JSONL patch line outside a code fence.
    const barePatch = tryParsePatchLine(line);
    if (barePatch) {
      flushText();
      if (!activeSpec) activeSpec = emptySpec();
      applySpecPatch(activeSpec, barePatch);
      activePatchCount += 1;
      continue;
    }

    // Ordinary prose line: close any bare JSONL spec run that preceded it.
    if (activeSpec) {
      finalizeActiveSpec();
    }
    currentText = appendTextLine(currentText, line);
  }

  // Handle trailing incomplete line when streaming (`complete: false`).
  if (hasTrailingPartial && trailingLine.length > 0) {
    if (inSpecFence) {
      // Incomplete patch inside an open ```spec fence — stay buffered.
      if (!activeSpec) activeSpec = emptySpec();
    } else if (inOtherCodeFence) {
      currentText = appendTextLine(currentText, trailingLine);
    } else if (looksLikePendingSpecLine(trailingLine)) {
      // Likely start of a ```spec fence or bare JSONL patch — keep buffered so
      // raw JSON/fence syntax never flashes in markdown.
      if (/^```spec\b/i.test(trailingLine.trimStart()) || /^\s*\{\s*"op"/.test(trailingLine)) {
        flushText();
        if (!activeSpec) {
          specPending = true;
          segments.push({ type: "spec-pending" });
        }
      }
    } else {
      // Definitely normal prose — flush eagerly so the final sentence streams live.
      if (activeSpec) {
        finalizeActiveSpec();
      }
      currentText = appendTextLine(currentText, trailingLine);
    }
  }

  // Finalize any still-open spec block (or pending spec fence while streaming).
  if (activeSpec) {
    if (activePatchCount > 0 && Boolean(activeSpec.root)) {
      segments.push({ type: "spec", spec: activeSpec });
    } else if (!complete && (inSpecFence || activePatchCount > 0)) {
      specPending = true;
      segments.push({ type: "spec-pending" });
    }
    activeSpec = null;
  } else if (!complete && inSpecFence) {
    specPending = true;
    segments.push({ type: "spec-pending" });
  }

  flushText();

  const firstSpec =
    segments.find(
      (segment): segment is InlineSpecSegment => segment.type === "spec",
    )?.spec ?? null;
  const hasSpec = firstSpec !== null;

  const prose = segments
    .filter((segment): segment is InlineTextSegment => segment.type === "text")
    .map((segment) => segment.text)
    .join("\n\n")
    .trim();

  return {
    segments,
    spec: firstSpec,
    hasSpec,
    specPending,
    prose,
  };
}

/** Serialize a compiled json-render Spec into clean readable text for Copy/Export. */
export function specToReadableText(spec: Spec): string {
  const lines: string[] = [];
  const visited = new Set<string>();
  const nonempty = (value: unknown) =>
    typeof value === "string" && value.trim() ? value.trim() : null;

  const walk = (key: string) => {
    if (!key || visited.has(key)) return;
    visited.add(key);
    const el = spec.elements[key];
    if (!el || typeof el !== "object") return;
    const props = (el.props ?? {}) as Record<string, unknown>;

    switch (el.type) {
      case "Card":
        if (typeof props.title === "string" && props.title.trim()) {
          lines.push(props.title.trim());
        }
        if (typeof props.description === "string" && props.description.trim()) {
          lines.push(props.description.trim());
        }
        break;
      case "Heading":
      case "Text":
      case "Callout":
        if (typeof props.title === "string" && props.title.trim()) {
          lines.push(props.title.trim());
        }
        if (typeof props.text === "string" && props.text.trim()) {
          lines.push(props.text.trim());
        }
        break;
      case "Metric":
        if (typeof props.label === "string" && typeof props.value === "string") {
          const hint = typeof props.hint === "string" && props.hint ? ` (${props.hint})` : "";
          lines.push(`${props.label}: ${props.value}${hint}`);
        }
        break;
      case "KeyValue":
        if (Array.isArray(props.items)) {
          for (const item of props.items) {
            if (item && typeof item === "object") {
              const rec = item as Record<string, unknown>;
              if (typeof rec.label === "string" && typeof rec.value === "string") {
                lines.push(`${rec.label}: ${rec.value}`);
              }
            }
          }
        }
        break;
      case "Table":
        if (Array.isArray(props.columns) && Array.isArray(props.rows)) {
          lines.push((props.columns as unknown[]).map(String).join(" | "));
          for (const row of props.rows) {
            if (Array.isArray(row)) {
              lines.push(row.map(String).join(" | "));
            }
          }
        }
        break;
      case "SearchResults":
        if (Array.isArray(props.items)) {
          for (const item of props.items) {
            if (item && typeof item === "object") {
              const rec = item as Record<string, unknown>;
              const parts = [rec.title, rec.source, rec.snippet].filter(
                (v): v is string => typeof v === "string" && v.trim().length > 0,
              );
              if (parts.length > 0) lines.push(`- ${parts.join(" — ")}`);
            }
          }
        }
        break;
      case "PhotoStrip":
      case "IllustratedRows": {
        const title = nonempty(props.title);
        const items = mediaItems(el.type, props.items);
        if (title && items.length) lines.push(title);
        for (const { label, description, imageCredit, imageSource } of items) {
          const detail = description ? `${label}: ${description}` : label;
          lines.push(`- ${[detail, imageCredit, imageSource].filter(Boolean).join(" — ")}`);
        }
        break;
      }
      case "Encyclopedia": {
        const title = nonempty(props.title);
        const lead = nonempty(props.lead);
        if (title) lines.push(title);
        if (lead) lines.push(lead);
        if (Array.isArray(props.infobox)) {
          for (const pair of props.infobox) {
            const label = nonempty(pair?.label);
            const value = nonempty(pair?.value);
            if (label && value) lines.push(`${label}: ${value}`);
          }
        }
        if (Array.isArray(props.sections)) {
          for (const section of props.sections) {
            const heading = nonempty(section?.heading);
            const body = nonempty(section?.body);
            if (heading) lines.push(heading);
            if (body) lines.push(body);
          }
        }
        break;
      }
      case "DailyBrief":
        if (Array.isArray(props.stories)) {
          for (const story of props.stories) {
            if (story && typeof story === "object") {
              const rec = story as Record<string, unknown>;
              const parts = [rec.headline ?? rec.title, rec.summary].filter(
                (v): v is string => typeof v === "string" && v.trim().length > 0,
              );
              if (parts.length > 0) lines.push(`- ${parts.join(" — ")}`);
            }
          }
        }
        break;
      default:
        if (typeof props.title === "string" && props.title.trim()) {
          lines.push(props.title.trim());
        }
        if (typeof props.summary === "string" && props.summary.trim()) {
          lines.push(props.summary.trim());
        }
        break;
    }

    if (Array.isArray(el.children)) {
      for (const childKey of el.children) {
        if (typeof childKey === "string") walk(childKey);
      }
    }
  };

  if (spec.root) walk(spec.root);
  return lines.join("\n").trim();
}

/** Join text parts then strip json-render patches for prose-only consumers. */
export function proseFromMessageText(text: string): string {
  return parseInlineSpec(text, { complete: true }).prose;
}

/**
 * Copy/export text for a message: preserves surrounding prose AND includes a
 * clean readable summary of any embedded json-render cards so widget-only
 * answers still copy meaningful text.
 */
export function copyableTextFromMessageText(text: string): string {
  const parsed = parseInlineSpec(text, { complete: true });
  const chunks: string[] = [];
  for (const segment of parsed.segments) {
    if (segment.type === "text" && segment.text.trim()) {
      chunks.push(segment.text.trim());
    } else if (segment.type === "spec") {
      const summary = specToReadableText(segment.spec);
      if (summary) chunks.push(summary);
    }
  }
  return chunks.join("\n\n").trim();
}
