import { TargetIcon } from "@/components/ui/icons";

import { EntityChatComposeSheet } from "@/components/chat/entity-chat-compose-sheet";

/** Goal-scoped new-chat sheet (To: @Goal). */
export function GoalChatComposeSheet({
  open,
  onClose,
  goalTitle,
  onSend,
}: {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly goalTitle: string;
  readonly onSend: (message: string) => Promise<void>;
}) {
  return (
    <EntityChatComposeSheet
      open={open}
      onClose={onClose}
      entityTitle={goalTitle}
      entityKind="goal"
      chipIcon={TargetIcon}
      onSend={onSend}
    />
  );
}
