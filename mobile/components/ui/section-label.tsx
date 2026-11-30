import { Text, type TextProps } from "@/components/ui/text";
import { cn } from "@/lib/utils";

export type SectionLabelProps = Omit<TextProps, "variant" | "weight" | "tone">;

/**
 * Uppercase eyebrow for hub sections and entity-detail source lists
 * (“Today”, “Notes · N”, “Source”).
 */
export function SectionLabel({ className, ...props }: SectionLabelProps) {
  return (
    <Text
      variant="secondary"
      weight="medium"
      tone="muted"
      className={cn("uppercase tracking-wide", className)}
      {...props}
    />
  );
}
