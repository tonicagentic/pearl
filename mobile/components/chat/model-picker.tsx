import {
  Alert,
  Platform,
  Pressable,
  ScrollView,
  View,
  type PressableProps,
} from "react-native";
import {
  BottomSheetModal,
  type BottomSheetModal as BottomSheetModalRef,
} from "@expo/ui/community/bottom-sheet";
import { CheckIcon, ChevronDownIcon } from "lucide-react-native";
import { useCallback, useRef, useState, useSyncExternalStore } from "react";
import { Pressable as GesturePressable } from "react-native-gesture-handler";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import * as Haptics from "expo-haptics";

import {
  pinComposerIfKeyboardVisible,
  useComposerChrome,
} from "@/components/assistant-ui/elements/composer-chrome";
import { COMPOSER_CHIP } from "@/components/assistant-ui/elements/composer-morph";
import { composerControlHitSlop } from "@/components/assistant-ui/elements/icon-button";
import { Icon } from "@/components/ui/icon";
import { Text } from "@/components/ui/text";
import { focusComposerInput } from "@/src/composer-input-focus";
import { KeyboardController } from "@/src/keyboard-controller";
import {
  COMPOSER_MODELS,
  COMPOSER_MODEL_SECTIONS,
  DEFAULT_MODEL_KEY,
  getModelSelection,
  setModelSelection,
  subscribeModelSelection,
  type ComposerModel,
} from "@/src/model-selection";

const SHEET_SNAP_POINTS = ["85%"] as const;

/**
 * Composer model switcher pill + bottom sheet.
 * Rendered in the composer open state; defaults to GPT 6.2 Sol.
 */
export function ComposerModelPicker({
  disabled = false,
}: {
  disabled?: boolean;
}) {
  const sheetRef = useRef<BottomSheetModalRef>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const restoreKeyboard = useRef(false);
  const insets = useSafeAreaInsets();
  const chrome = useComposerChrome();
  const selectedKey = useSyncExternalStore(
    subscribeModelSelection,
    getModelSelection,
    getModelSelection,
  );
  const selectedModel =
    COMPOSER_MODELS.find((model) => model.key === selectedKey) ??
    COMPOSER_MODELS[0];
  const isPinned = selectedModel.key !== DEFAULT_MODEL_KEY;

  const openMenu = useCallback(() => {
    if (disabled) return;
    pinComposerIfKeyboardVisible(chrome);
    restoreKeyboard.current = KeyboardController.isVisible();
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    setMenuOpen(true);
    sheetRef.current?.present();
  }, [chrome, disabled]);

  const finishClose = useCallback(() => {
    setMenuOpen(false);
    chrome?.scheduleCollapse();
    if (!restoreKeyboard.current) return;
    restoreKeyboard.current = false;
    setTimeout(() => focusComposerInput(), 60);
  }, [chrome]);

  const closeMenu = useCallback(() => {
    sheetRef.current?.dismiss();
    finishClose();
  }, [finishClose]);

  const selectModel = useCallback(
    (key: string) => {
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(
        () => {},
      );
      void setModelSelection(key).catch(() =>
        Alert.alert(
          "Could not save model choice",
          "Try selecting the model again.",
        ),
      );
      closeMenu();
    },
    [closeMenu],
  );

  const isIos = Platform.OS === "ios";
  const Trigger = isIos ? GesturePressable : Pressable;

  return (
    <View>
      <Trigger
        accessibilityLabel={`Model: ${selectedModel.label}`}
        accessibilityRole="button"
        accessibilityState={{ expanded: menuOpen, disabled }}
        className={
          isIos
            ? "bg-muted active:bg-muted/80 flex-row items-center gap-1 rounded-full px-3"
            : "bg-muted active:bg-muted/80 min-h-11 flex-row items-center gap-1 rounded-full px-3.5"
        }
        disabled={disabled}
        hitSlop={composerControlHitSlop}
        onPress={openMenu}
        style={
          isIos
            ? {
                height: COMPOSER_CHIP,
                maxWidth: 184,
                opacity: disabled ? 0.5 : 1,
              }
            : {
                maxWidth: 200,
                opacity: disabled ? 0.5 : 1,
              }
        }
      >
        <Text
          variant="secondary"
          weight="medium"
          tone={isPinned ? "default" : "muted"}
          numberOfLines={1}
          ellipsizeMode="tail"
          className="shrink"
        >
          {selectedModel.label}
        </Text>
        <Icon
          as={ChevronDownIcon}
          className={
            isPinned
              ? "text-foreground/80 size-3.5 shrink-0"
              : "text-muted-foreground size-3.5 shrink-0"
          }
        />
      </Trigger>

      <BottomSheetModal
        ref={sheetRef}
        snapPoints={[...SHEET_SNAP_POINTS]}
        enablePanDownToClose
        onClose={finishClose}
      >
        <ScrollView
          nestedScrollEnabled
          className="px-4"
          contentContainerClassName="gap-5 pb-2"
          contentContainerStyle={{
            paddingBottom: Math.max(insets.bottom, 16) + 8,
          }}
          keyboardShouldPersistTaps="handled"
        >
          {COMPOSER_MODEL_SECTIONS.map((section) => (
            <View key={section.id} className="gap-2">
              <View className="px-1">
                <Text
                  variant="secondary"
                  className="uppercase tracking-[0.04em]"
                >
                  {section.title}
                </Text>
                {section.description ? (
                  <Text variant="secondary" className="mt-1">
                    {section.description}
                  </Text>
                ) : null}
              </View>
              <View className="overflow-hidden rounded-xl border border-border/60 bg-popover p-1">
                {section.models.map((model) => (
                  <ModelOption
                    key={model.key}
                    model={model}
                    isSelected={model.key === selectedModel.key}
                    onPress={() => selectModel(model.key)}
                  />
                ))}
              </View>
            </View>
          ))}
        </ScrollView>
      </BottomSheetModal>
    </View>
  );
}

function ModelOption({
  model,
  isSelected,
  onPress,
}: {
  readonly model: ComposerModel;
  readonly isSelected: boolean;
  readonly onPress: PressableProps["onPress"];
}) {
  return (
    <Pressable
      accessibilityRole="menuitem"
      accessibilityState={{ selected: isSelected }}
      className={`min-h-12 flex-row items-center justify-between gap-2 rounded-lg px-3 py-2 ${isSelected ? "bg-accent/60" : ""}`}
      onPress={onPress}
    >
      <View className="min-w-0 flex-1 gap-0.5">
        <View className="flex-row items-center gap-2">
          <Text variant="secondary" tone="default" weight="medium">
            {model.label}
          </Text>
          {model.openWeight ? (
            <View className="rounded-full bg-muted px-2 py-0.5">
              <Text variant="caption" weight="medium">
                Open Weight
              </Text>
            </View>
          ) : null}
        </View>
        <Text variant="caption">{`by ${model.company}`}</Text>
      </View>
      {isSelected ? (
        <Icon as={CheckIcon} className="text-foreground size-4 shrink-0" />
      ) : null}
    </Pressable>
  );
}
