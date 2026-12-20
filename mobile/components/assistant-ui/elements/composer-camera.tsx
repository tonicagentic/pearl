import { Icon } from "@/components/ui/icon";
import { Text } from "@/components/ui/text";
import { ChevronLeftIcon, SwitchCameraIcon } from "@/components/ui/icons";
import { CameraView, useCameraPermissions, type CameraType } from "expo-camera";
import * as Haptics from "expo-haptics";
import { useCallback, useRef, useState, type FC } from "react";
import {
  ActivityIndicator,
  Linking,
  Modal,
  Pressable,
  StyleSheet,
  View,
} from "react-native";

export type ComposerCameraPhoto = {
  readonly uri: string;
  readonly width: number;
  readonly height: number;
  readonly fileName: string;
};

/**
 * ChatGPT-style composer camera: a rounded card floating over the chat with
 * back / shutter / flip along the bottom edge. The shot attaches the moment
 * the shutter fires — no review step.
 */
export const ComposerCamera: FC<{
  readonly visible: boolean;
  readonly onClose: () => void;
  readonly onCapture: (photo: ComposerCameraPhoto) => void;
}> = ({ visible, onClose, onCapture }) => {
  const cameraRef = useRef<CameraView>(null);
  const [permission, requestPermission] = useCameraPermissions();
  const [facing, setFacing] = useState<CameraType>("back");
  const [ready, setReady] = useState(false);
  const [capturing, setCapturing] = useState(false);

  const takePhoto = useCallback(async () => {
    if (capturing || !ready) return;
    setCapturing(true);
    try {
      const picture = await cameraRef.current?.takePictureAsync({
        quality: 0.85,
      });
      if (!picture?.uri) return;
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(
        () => {},
      );
      onCapture({
        uri: picture.uri,
        width: picture.width,
        height: picture.height,
        fileName: `photo-${Date.now()}.jpg`,
      });
    } catch {
      // Camera hiccup — stay on the viewfinder so the user can retry.
    } finally {
      setCapturing(false);
    }
  }, [capturing, onCapture, ready]);

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={onClose}
    >
      <View className="flex-1 justify-end">
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Close camera"
          className="absolute inset-0 bg-black/25"
          onPress={onClose}
        />
        <View className="mx-2 mb-2 h-[58%] overflow-hidden rounded-[28px] bg-black">
          {permission == null ? (
            <View className="flex-1 items-center justify-center">
              <ActivityIndicator color="#fff" />
            </View>
          ) : !permission.granted ? (
            <View className="flex-1 items-center justify-center gap-4 px-8">
              <Text className="text-center text-[16px] leading-[23px] text-white">
                Pearl uses the camera so you can take a photo and attach it in
                chat.
              </Text>
              {permission.canAskAgain ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Allow camera access"
                  className="rounded-full bg-white px-6 py-3 active:opacity-80"
                  onPress={() => void requestPermission()}
                >
                  <Text weight="semibold" className="text-black">
                    Allow camera access
                  </Text>
                </Pressable>
              ) : (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Open Settings"
                  className="rounded-full bg-white px-6 py-3 active:opacity-80"
                  onPress={() => void Linking.openSettings()}
                >
                  <Text weight="semibold" className="text-black">
                    Open Settings
                  </Text>
                </Pressable>
              )}
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Cancel"
                className="px-4 py-2 active:opacity-70"
                onPress={onClose}
              >
                <Text className="text-white/80">Cancel</Text>
              </Pressable>
            </View>
          ) : (
            <>
              <CameraView
                ref={cameraRef}
                style={StyleSheet.absoluteFill}
                facing={facing}
                mode="picture"
                mute
                animateShutter={false}
                onCameraReady={() => setReady(true)}
                onMountError={onClose}
              />
              <View className="absolute inset-x-0 bottom-0 flex-row items-center justify-between px-5 pb-5">
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Close camera"
                  className="size-11 items-center justify-center rounded-full bg-black/45 active:opacity-70"
                  onPress={onClose}
                >
                  <Icon as={ChevronLeftIcon} className="size-5 text-white" />
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Take photo"
                  disabled={capturing}
                  className="size-[72px] items-center justify-center rounded-full border-4 border-white active:opacity-80"
                  onPress={() => void takePhoto()}
                >
                  <View className="size-[56px] rounded-full bg-white" />
                  {capturing ? (
                    <ActivityIndicator color="#000" className="absolute" />
                  ) : null}
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Flip camera"
                  className="size-11 items-center justify-center rounded-full bg-black/45 active:opacity-70"
                  onPress={() =>
                    setFacing((current) =>
                      current === "back" ? "front" : "back",
                    )
                  }
                >
                  <Icon as={SwitchCameraIcon} className="size-5 text-white" />
                </Pressable>
              </View>
            </>
          )}
        </View>
      </View>
    </Modal>
  );
};
