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
 * Prefer keeping an unclosed fence entirely in the open tail. Otherwise split
 * on the last blank line, then the last newline, else the whole string is open.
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

  const blank = src.lastIndexOf("\n\n");
  if (blank >= 0) {
    return {
      closed: src.slice(0, blank + 2),
      open: src.slice(blank + 2),
    };
  }
  const newline = src.lastIndexOf("\n");
  if (newline >= 0) {
    return {
      closed: src.slice(0, newline + 1),
      open: src.slice(newline + 1),
    };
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
