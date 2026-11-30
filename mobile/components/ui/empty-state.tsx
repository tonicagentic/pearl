import { Text } from "@/components/ui/text";
import { cn } from "@/lib/utils";

/** Muted empty-list copy with shared padding. */
export function EmptyState({
  text,
  className,
}: {
  readonly text: string;
  readonly className?: string;
}) {
  return (
    <Text
      variant="secondary"
      tone="muted"
      className={cn("px-3 py-4", className)}
    >
      {text}
    </Text>
  );
}
