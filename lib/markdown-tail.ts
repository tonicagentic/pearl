/**
 * Split streaming markdown into a settled closed prefix (safe to cache) and
 * an open incomplete tail (must reparse each frame). Ported from pearl-macos
 * MarkdownText.splitClosedAndOpen.
 */

export type MarkdownTailSplit = {
  readonly closed: string;
  readonly open: string;
};

/**
 * Keep fences intact. A single newline can continue a paragraph, table or
 * list; splitting there adds a spurious block gap that vanishes on settle.
 */
export function splitClosedAndOpen(src: string): MarkdownTailSplit {
  if (!src) return { closed: "", open: "" };

  const fence = "```";
  const parts = src.split(fence);
  if (parts.length % 2 === 0) {
    // Odd fence count (opened, not closed): open starts at the last fence.
    let seen = 0;
    let idx = 0;
    let lastFence = 0;
    while (idx < src.length) {
      const found = src.indexOf(fence, idx);
      if (found < 0) break;
      seen += 1;
      lastFence = found;
      idx = found + fence.length;
    }
    if (seen % 2 === 1) {
      return {
        closed: src.slice(0, lastFence),
        open: src.slice(lastFence),
      };
    }
  }

  // A blank line inside a completed code block is not a paragraph boundary.
  const blank = src.lastIndexOf("\n\n");
  const close = src.lastIndexOf(fence);
  if (blank > close) {
    return {
      closed: src.slice(0, blank + 2),
      open: src.slice(blank + 2),
    };
  }
  if (close >= 0) {
    const boundary = src.indexOf("\n", close + fence.length);
    const end = boundary < 0 ? src.length : boundary + 1;
    return { closed: src.slice(0, end), open: src.slice(end) };
  }
  return { closed: "", open: src };
}

/**
 * Close dangling inline markers so Marked can paint bold/code while the
 * model is mid-token (avoids flashing raw `**` during the live reveal).
 */
export function stabilizeStreamingMarkdown(src: string): string {
  let s = src;
  const fence = "```";
  const fenceCount = s.split(fence).length - 1;
  if (fenceCount % 2 === 1) {
    s += `\n${fence}`;
  }
  // Only balance inline backticks / bold outside fenced code blocks so code
  // containing odd backticks (e.g. template literals) does not append stray
  // ticks after the closing fence.
  const segments = s.split(fence);
  const trailingText = segments[segments.length - 1] ?? "";
  if (segments.length % 2 === 1 && trailingText.length > 0) {
    const ticks = (trailingText.match(/`/g) || []).length;
    if (ticks % 2 === 1) s += "`";
    const bolds = (trailingText.match(/\*\*/g) || []).length;
    if (bolds % 2 === 1) s += "**";
  }
  return s;
}
