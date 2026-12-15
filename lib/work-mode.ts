import { isBuiltinSpecialistSlug, type BuiltinSpecialistSlug } from "./builtin-specialists/catalog.ts";

/** A per-chat preference. This is neither the chat's filing key nor permission to act. */
export type WorkMode = "auto" | BuiltinSpecialistSlug;

export const WORK_MODES = [
  { key: "auto", label: "Auto" },
  { key: "coder", label: "Code" },
  { key: "researcher", label: "Research" },
  { key: "designer", label: "Design" },
  { key: "mail", label: "Mail" },
  { key: "updates", label: "Updates" },
  { key: "list-builder", label: "List Builder" },
] as const satisfies readonly { key: WorkMode; label: string }[];

export function isWorkMode(value: unknown): value is WorkMode {
  return value === "auto" || (typeof value === "string" && isBuiltinSpecialistSlug(value));
}

export function normalizeWorkMode(value: unknown): WorkMode {
  return isWorkMode(value) ? value : "auto";
}
