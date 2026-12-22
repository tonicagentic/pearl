export type TokenPassCapacityKind = "window" | "monthly" | "inactive";

function errorText(error: unknown, depth = 0): string {
  if (!error || depth > 3) return "";
  if (typeof error === "string") return error;
  if (error instanceof Error) {
    return `${error.name} ${error.message} ${errorText(error.cause, depth + 1)}`;
  }
  if (typeof error !== "object") return String(error);
  const record = error as Record<string, unknown>;
  return [
    record.code,
    record.type,
    record.reason,
    record.message,
    record.cause,
  ]
    .map((value) =>
      typeof value === "object"
        ? errorText(value, depth + 1)
        : String(value ?? ""),
    )
    .join(" ");
}

export function tokenPassCapacityKind(
  error: unknown,
): TokenPassCapacityKind | null {
  const text = errorText(error).toLowerCase();
  if (!text.includes("token pass")) return null;
  if (
    text.includes("5-hour limit") ||
    (text.includes("rate_limit_exceeded") && text.includes("token pass"))
  ) {
    return "window";
  }
  if (
    text.includes("credits are used up") ||
    text.includes("next billing cycle")
  ) {
    return "monthly";
  }
  if (
    text.includes("requires an active") ||
    text.includes("scoped to vercel token pass") ||
    text.includes("token pass models")
  ) {
    return "inactive";
  }
  return null;
}

export function tokenPassCapacityMessage(error: unknown): string | null {
  switch (tokenPassCapacityKind(error)) {
    case "window":
      return "The shared free-model window is resting. Try again after it resets, or upgrade for uninterrupted access.";
    case "monthly":
      return "This month’s shared free-model capacity is used. Try again after it resets, or upgrade for uninterrupted access.";
    case "inactive":
      return "Free-model access is temporarily unavailable. Try again later, or upgrade for uninterrupted access.";
    default:
      return null;
  }
}
