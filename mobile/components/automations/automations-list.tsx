import type { AutomationDto } from "@/src/automations-client";

/** Android / web stub — iOS uses `automations-list.ios.tsx`. */
export function AutomationsListIOS(_props: {
  readonly rows: readonly AutomationDto[];
  readonly busyId: string | null;
  readonly pending: boolean;
  readonly showError: boolean;
  readonly contentBottomInset: number;
  readonly onOpenEdit: (id: string) => void;
  readonly onToggle: (row: AutomationDto, enabled: boolean) => void;
  readonly onDelete: (row: AutomationDto) => void;
  readonly onRetry: () => void;
}) {
  return null;
}