import { useEffect } from "react";

import { Text } from "@/components/ui/text";

/**
 * Tax tab content moved into Income. Kept so old imports don't break;
 * hub no longer renders this panel.
 */
export function FinancesTaxPanel({
  onFoldIntoIncome,
}: {
  readonly onFoldIntoIncome?: () => void;
} = {}) {
  useEffect(() => {
    onFoldIntoIncome?.();
  }, [onFoldIntoIncome]);

  return (
    <Text variant="secondary" tone="muted">
      Tax is on the Income tab.
    </Text>
  );
}
