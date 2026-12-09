import { Text, type TextProps } from "@/components/ui/text";

export type SectionLabelProps = Omit<TextProps, "variant" | "weight" | "tone">;

/**
 * Sentence-case muted caption for hub sections and entity-detail lists
 * (“Open”, “Documents · N”, “Today”). Never use all caps.
 */
export function SectionLabel({ className, ...props }: SectionLabelProps) {
  return (
    <Text
      variant="secondary"
      weight="medium"
      tone="muted"
      className={className}
      {...props}
    />
  );
}
