export type DocumentCommand =
  | "focus"
  | "blur"
  | "link"
  | "bold"
  | "italic"
  | "underline"
  | "strike"
  | "h1"
  | "h2"
  | "h3"
  | "code"
  | "blockquote"
  | "bulletList"
  | "orderedList"
  | "taskList"
  | "indent"
  | "outdent";

export type DocumentFormat = {
  active: DocumentCommand[];
  selection: string;
  link: string | null;
  canIndent: boolean;
  canOutdent: boolean;
};

export function documentLink(value: string): string | null {
  const input = value.trim();
  if (!input || /\s/.test(input)) return null;
  const url = /^[a-z][a-z\d+.-]*:/i.test(input) ? input : `https://${input}`;
  try {
    const parsed = new URL(url);
    if (parsed.protocol === "mailto:" && parsed.pathname.includes("@")) return url;
    if (!["https:", "http:"].includes(parsed.protocol) || !parsed.hostname) return null;
    return url;
  } catch {
    return null;
  }
}
