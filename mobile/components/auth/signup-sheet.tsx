import { Modal, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { XIcon } from "@/components/ui/icons";

import { SignInScreen } from "@/components/auth/sign-in-screen";
import { IconButton } from "@/components/ui/icon-button";

/**
 * Modal hosting the continue-method auth gate so a guest can upgrade in place.
 * Skips the Pearl intro carousel — that only runs on cold signed-out entry.
 */
export function SignupSheet({
  open,
  onClose,
}: {
  readonly open: boolean;
  readonly onClose: () => void;
}) {
  const insets = useSafeAreaInsets();

  return (
    <Modal
      visible={open}
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={onClose}
    >
      <View
        className="flex-1 bg-background"
        style={{ paddingTop: insets.top }}
      >
        <View className="h-11 justify-center px-4">
          <IconButton
            label="Close"
            icon={XIcon}
            iconSize={22}
            size="sm"
            hitSlop={12}
            onPress={onClose}
            className="self-start"
          />
        </View>
        <SignInScreen skipIntro />
      </View>
    </Modal>
  );
}
