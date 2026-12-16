import {
  Alert,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
  type PressableProps,
} from "react-native";
import {
  BottomSheetModal,
  type BottomSheetModal as BottomSheetModalRef,
} from "@expo/ui/community/bottom-sheet";
import { CheckIcon, ChevronDownIcon, CpuIcon, XIcon } from "@/components/ui/icons";
import { useCallback, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { Pressable as GesturePressable } from "react-native-gesture-handler";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Svg, { Circle, Line, Path } from "react-native-svg";
import * as Haptics from "expo-haptics";

import {
  pinComposerIfKeyboardVisible,
  useComposerChrome,
} from "@/components/assistant-ui/elements/composer-chrome";
import { COMPOSER_CHIP } from "@/components/assistant-ui/elements/composer-morph";
import { composerControlHitSlopInsets } from "@/components/assistant-ui/elements/icon-button";
import { Icon } from "@/components/ui/icon";
import { Text } from "@/components/ui/text";
import { useActiveChat } from "@/src/chat/context-hooks";
import { getRemoteAgentSelection, subscribeRemoteAgentSelection } from "@/src/remote-agent-selection";
import { WORK_MODES } from "../../../lib/work-mode";
import { focusComposerInput } from "@/src/composer-input-focus";
import { KeyboardController } from "@/src/keyboard-controller";
import {
  COMPOSER_MODELS,
  DEFAULT_MODEL_KEY,
  getModelSelection,
  setModelSelection,
  subscribeModelSelection,
  type ComposerModel,
} from "@/src/model-selection";
import { usePearlForeground } from "@/src/navigation-theme";

const SHEET_SNAP_POINTS = ["85%"] as const;

const COMPANY_ORDER: Readonly<Record<string, number>> = {
  Pearl: 0,
  OpenAI: 1,
  Google: 2,
  Anthropic: 3,
  "Thinking Machines": 4,
  "Z.ai": 5,
  xAI: 6,
  Meta: 7,
};

function orderModelsByFamily(
  models: readonly ComposerModel[],
): readonly ComposerModel[] {
  return [...models].sort((a, b) => {
    const rankA = COMPANY_ORDER[a.company] ?? 99;
    const rankB = COMPANY_ORDER[b.company] ?? 99;
    return rankA - rankB;
  });
}

/**
 * Composer model switcher trigger + simplified bottom sheet.
 * Rendered in the composer open state; defaults to GPT 6.2 Sol.
 */
export function ComposerModelPicker({
  disabled = false,
}: {
  disabled?: boolean;
}) {
  const sheetRef = useRef<BottomSheetModalRef>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [modesOpen, setModesOpen] = useState(false);
  const { activeCustomAgent, activeWorkMode, workModeLocked, setActiveWorkMode } = useActiveChat();
  const remote = useSyncExternalStore(
    subscribeRemoteAgentSelection, getRemoteAgentSelection, getRemoteAgentSelection,
  );
  const mode = !activeCustomAgent && !remote
    ? WORK_MODES.find(({ key }) => key === activeWorkMode)
    : undefined;
  const modePrefix = mode && mode.key !== "auto" ? `${mode.label} · ` : "";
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

  const orderedModels = useMemo(() => orderModelsByFamily(COMPOSER_MODELS), []);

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
    setModesOpen(false);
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
    <>
      <Trigger
        accessibilityLabel={`${modePrefix}Model: ${selectedModel.label}`}
        accessibilityRole="button"
        accessibilityState={{ expanded: menuOpen, disabled }}
        disabled={disabled}
        hitSlop={composerControlHitSlopInsets}
        onPress={openMenu}
        style={({ pressed }) => ({
          height: COMPOSER_CHIP,
          maxWidth: isIos ? 196 : 210,
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "center",
          gap: 4,
          paddingHorizontal: 10,
          borderRadius: 999,
          opacity: disabled ? 0.5 : pressed ? 0.65 : 1,
        })}
        className="bg-muted/70"
      >
        <Text
          variant="secondary"
          weight="medium"
          tone={isPinned ? "default" : "muted"}
          numberOfLines={1}
          ellipsizeMode="tail"
          className="shrink"
          style={isIos ? undefined : { includeFontPadding: false }}
        >
          {modePrefix}{selectedModel.label}
        </Text>
        <Icon
          as={ChevronDownIcon}
          size={13}
          className={isPinned ? "text-foreground/75" : "text-muted-foreground"}
        />
      </Trigger>

      <BottomSheetModal
        ref={sheetRef}
        snapPoints={[...SHEET_SNAP_POINTS]}
        enablePanDownToClose
        onClose={finishClose}
      >
        <View className="relative flex-row items-center justify-center px-5 pt-1 pb-4">
          <Text variant="label" weight="semibold" className="text-[17px]">
            {mode ? "Model & work mode" : "Models"}
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Close"
            onPress={closeMenu}
            hitSlop={8}
            className="bg-card border-border/50 absolute right-4 size-9 items-center justify-center rounded-full border active:opacity-70"
          >
            <Icon as={XIcon} className="text-foreground size-4" />
          </Pressable>
        </View>

        <ScrollView
          nestedScrollEnabled
          showsVerticalScrollIndicator={false}
          className="px-4"
          contentContainerStyle={{
            paddingBottom: Math.max(insets.bottom, 16) + 12,
          }}
          keyboardShouldPersistTaps="handled"
        >
          {mode ? (
            <View className="bg-muted/55 dark:bg-card mb-3 overflow-hidden rounded-2xl">
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Work mode: ${mode.label}`}
                accessibilityState={{ expanded: modesOpen, disabled: workModeLocked }}
                disabled={workModeLocked}
                className="min-h-[54px] flex-row items-center gap-2 px-4 active:bg-foreground/5"
                onPress={() => setModesOpen((open) => !open)}
              >
                <Text variant="body" weight="medium" className="flex-1">Work mode</Text>
                <Text variant="body" tone="muted">{mode.label}</Text>
                <Icon as={ChevronDownIcon} size={16} className="text-muted-foreground" />
              </Pressable>
              {modesOpen && WORK_MODES.map(({ key, label }) => (
                <Pressable
                  key={key}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: key === mode.key, disabled: workModeLocked }}
                  disabled={workModeLocked}
                  className="min-h-12 flex-row items-center justify-between px-4 active:bg-foreground/5"
                  onPress={() => {
                    void setActiveWorkMode(key).catch(() =>
                      Alert.alert("Could not save work mode", "Check your connection and try again."),
                    );
                    closeMenu();
                  }}
                >
                  <Text variant="body">{label}</Text>
                  {key === mode.key && <Icon as={CheckIcon} className="text-primary size-5" />}
                </Pressable>
              ))}
            </View>
          ) : null}
          <View className="bg-muted/55 dark:bg-card overflow-hidden rounded-2xl">
            {orderedModels.map((model, index) => (
              <View key={model.key}>
                {index > 0 ? (
                  <View
                    className="bg-border/60"
                    style={{ height: StyleSheet.hairlineWidth }}
                  />
                ) : null}
                <ModelOption
                  model={model}
                  isSelected={model.key === selectedModel.key}
                  onPress={() => selectModel(model.key)}
                />
              </View>
            ))}
          </View>
        </ScrollView>
      </BottomSheetModal>
    </>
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
  const isAuto = model.key === "auto";

  return (
    <Pressable
      accessibilityRole="menuitem"
      accessibilityState={{ selected: isSelected }}
      className="min-h-[54px] flex-row items-center justify-between gap-3 px-4 py-3.5 active:bg-foreground/5"
      onPress={onPress}
    >
      <View
        className={`min-w-0 flex-1 flex-row gap-3 ${isAuto ? "items-start" : "items-center"}`}
      >
        <View
          className={`size-5 shrink-0 items-center justify-center ${isAuto ? "mt-0.5" : ""}`}
        >
          <ModelProviderMark model={model} />
        </View>
        <View className="min-w-0 flex-1">
          <View className="flex-row items-center gap-2">
            <Text
              variant="body"
              tone="default"
              weight={isSelected ? "medium" : "regular"}
              numberOfLines={1}
              className="text-[16px] leading-[22px]"
            >
              {model.label}
            </Text>
            {model.openWeight ? (
              <View className="bg-foreground/8 rounded-full px-2 py-0.5">
                <Text
                  variant="caption"
                  tone="muted"
                  weight="medium"
                  className="text-[11px]"
                >
                  Open
                </Text>
              </View>
            ) : null}
          </View>
          {isAuto ? (
            <Text
              variant="secondary"
              tone="muted"
              className="mt-1 text-[14px] leading-[19px]"
            >
              Best for everyday requests
            </Text>
          ) : null}
        </View>
      </View>

      {isSelected ? (
        <Icon as={CheckIcon} className="text-primary size-5 shrink-0" />
      ) : null}
    </Pressable>
  );
}

function ModelProviderMark({ model }: { readonly model: ComposerModel }) {
  const foreground = usePearlForeground();

  if (model.key === "auto") {
    return <Icon as={CpuIcon} className="text-foreground/80 size-[18px]" />;
  }

  const color = foreground;

  switch (model.company) {
    case "OpenAI":
      return (
        <Svg width={18} height={18} viewBox="0 0 24 24" fill="none">
          <Path
            d="M21.2 10.1a5.4 5.4 0 0 0-.47-4.44 5.5 5.5 0 0 0-5.9-2.64A5.4 5.4 0 0 0 10.75 1.2a5.5 5.5 0 0 0-5.24 3.8A5.4 5.4 0 0 0 1.9 7.62a5.5 5.5 0 0 0 .68 6.44 5.4 5.4 0 0 0 .47 4.44 5.5 5.5 0 0 0 5.9 2.64 5.4 5.4 0 0 0 4.08 1.82 5.5 5.5 0 0 0 5.24-3.8 5.4 5.4 0 0 0 3.61-2.62 5.5 5.5 0 0 0-.68-6.44Z"
            stroke={color}
            strokeWidth={1.6}
            strokeOpacity={0.75}
          />
          <Path
            d="M9.5 8.5 14.5 5.7M14.5 8.5v5.8M14.5 15.5l-5 2.8M9.5 15.5V9.7"
            stroke={color}
            strokeWidth={1.4}
            strokeLinecap="round"
            strokeOpacity={0.75}
          />
        </Svg>
      );
    case "Google":
      return (
        <Svg width={18} height={18} viewBox="0 0 24 24" fill="none">
          <Path
            d="M12 2C12 7.8 16.2 12 22 12C16.2 12 12 16.2 12 22C12 16.2 7.8 12 2 12C7.8 12 12 7.8 12 2Z"
            fill={color}
            fillOpacity={0.75}
          />
        </Svg>
      );
    case "Anthropic":
      return (
        <Svg width={18} height={18} viewBox="0 0 24 24" fill="none">
          <Line x1={12} y1={3} x2={12} y2={21} stroke={color} strokeWidth={1.7} strokeLinecap="round" strokeOpacity={0.78} />
          <Line x1={3} y1={12} x2={21} y2={12} stroke={color} strokeWidth={1.7} strokeLinecap="round" strokeOpacity={0.78} />
          <Line x1={5.6} y1={5.6} x2={18.4} y2={18.4} stroke={color} strokeWidth={1.7} strokeLinecap="round" strokeOpacity={0.78} />
          <Line x1={18.4} y1={5.6} x2={5.6} y2={18.4} stroke={color} strokeWidth={1.7} strokeLinecap="round" strokeOpacity={0.78} />
          <Line x1={8.5} y1={3.7} x2={15.5} y2={20.3} stroke={color} strokeWidth={1.3} strokeLinecap="round" strokeOpacity={0.65} />
          <Line x1={15.5} y1={3.7} x2={8.5} y2={20.3} stroke={color} strokeWidth={1.3} strokeLinecap="round" strokeOpacity={0.65} />
        </Svg>
      );
    case "xAI":
      return (
        <Svg width={18} height={18} viewBox="0 0 24 24" fill="none">
          <Circle cx={12} cy={12} r={7.2} stroke={color} strokeWidth={1.8} strokeOpacity={0.78} />
          <Line x1={5} y1={19} x2={19} y2={5} stroke={color} strokeWidth={1.8} strokeLinecap="round" strokeOpacity={0.78} />
        </Svg>
      );
    case "Z.ai":
      return (
        <Svg width={18} height={18} viewBox="0 0 24 24" fill="none">
          <Path
            d="M5 6H19L5 18H19"
            stroke={color}
            strokeWidth={2.2}
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeOpacity={0.78}
          />
        </Svg>
      );
    case "Meta":
      return (
        <Svg width={18} height={18} viewBox="0 0 24 24" fill="none">
          <Path
            d="M7.5 16.5C5.2 16.5 3.5 14.7 3.5 12.2C3.5 9.6 5.4 7.5 7.7 7.5C10.1 7.5 11.4 10.2 12 12C12.6 13.8 13.9 16.5 16.3 16.5C18.6 16.5 20.5 14.4 20.5 11.8C20.5 9.3 18.8 7.5 16.5 7.5C14.1 7.5 12.8 10.2 12 12C11.2 13.8 9.9 16.5 7.5 16.5Z"
            stroke={color}
            strokeWidth={1.8}
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeOpacity={0.78}
          />
        </Svg>
      );
    default:
      return (
        <Svg width={18} height={18} viewBox="0 0 24 24" fill="none">
          <Path
            d="M12 3.5L20 12L12 20.5L4 12L12 3.5Z"
            stroke={color}
            strokeWidth={1.8}
            strokeLinejoin="round"
            strokeOpacity={0.75}
          />
          <Circle cx={12} cy={12} r={2.2} fill={color} fillOpacity={0.75} />
        </Svg>
      );
  }
}
