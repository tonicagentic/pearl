import { router } from "expo-router";
import { Pressable, View } from "react-native";
import { Text } from "@/components/ui/text";
import { paidActionMessage, type PaidActionGate } from "@/src/chat/paid-action";

export function ComposerAccessNotice({
  gate,
  onSignup,
  message,
}: {
  readonly gate: PaidActionGate;
  readonly onSignup: () => void;
  readonly message?: string;
}) {
  const { block } = gate;
  if (!block) return null;
  const signup = block === "signup";
  return (
    <View
      accessibilityLiveRegion="polite"
      className="bg-card border-border/60 mx-4 mb-2 flex-row items-center gap-2 rounded-2xl border px-3 py-1.5"
    >
      <Text variant="secondary" className="flex-1 py-1">
        {message?.trim() || paidActionMessage[block]}
      </Text>
      {block !== "offline" && (
        <Pressable
          accessibilityRole="button"
          testID={signup ? "chat-signup" : "chat-manage-billing"}
          className="min-h-11 justify-center px-2 active:opacity-60"
          onPress={signup ? onSignup : () => router.push("/settings/billing")}
        >
          <Text variant="label">{signup ? "Sign up" : "View billing"}</Text>
        </Pressable>
      )}
    </View>
  );
}
