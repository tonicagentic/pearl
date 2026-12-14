import { useActions } from "@json-render/react-native";
import { createContext, useContext } from "react";
import { Button, type ButtonProps } from "@/components/ui/button";

// Outside chat (e.g. onboarding) the host provides its own action handlers.
export const CardBusyContext = createContext(false);

export function CardReply({
  label,
  message,
  variant = "primary",
}: {
  label: string;
  message: string;
  variant?: ButtonProps["variant"];
}) {
  const actions = useActions();
  const busy = useContext(CardBusyContext);
  if (!label.trim() || !message.trim()) return null;
  return (
    <Button
      size="sm"
      variant={variant}
      label={label}
      disabled={busy}
      onPress={() => void actions.execute({ action: "reply", params: { message } })}
    />
  );
}
