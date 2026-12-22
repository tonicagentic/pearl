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
import { CheckIcon, ChevronDownIcon, CpuIcon } from "@/components/ui/icons";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { Pressable as GesturePressable } from "react-native-gesture-handler";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Svg, { Circle, Line, Path } from "react-native-svg";
import * as Haptics from "expo-haptics";
import { router } from "expo-router";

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
  getThinkingLevel,
  setModelSelection,
  setThinkingLevel,
  subscribeModelSelection,
  subscribeThinkingLevel,
  THINKING_LEVELS,
  type ComposerModel,
  type ThinkingLevel,
} from "@/src/model-selection";
import { usePearlForeground } from "@/src/navigation-theme";
import { getBillingTier, subscribeBillingTier } from "@/src/billing-client";

const SHEET_SNAP_POINTS = ["60%"] as const;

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
  const billingTier = useSyncExternalStore(
    subscribeBillingTier,
    getBillingTier,
    getBillingTier,
  );
  const freeTier = billingTier === "free";
  const selectedKey = useSyncExternalStore(
    subscribeModelSelection,
    getModelSelection,
    getModelSelection,
  );
  const selectedModelBase =
    COMPOSER_MODELS.find((model) =>
      model.key === (freeTier ? "auto" : selectedKey),
    ) ??
    COMPOSER_MODELS[0];
  const selectedModel = freeTier
    ? { ...selectedModelBase, label: "Free" }
    : selectedModelBase;
  const isPinned = selectedModel.key !== DEFAULT_MODEL_KEY;
  const thinkingLevel = useSyncExternalStore(
    subscribeThinkingLevel,
    getThinkingLevel,
    getThinkingLevel,
  );
  const thinkingLabel = thinkingLevel
    ? THINKING_LEVELS.find((level) => level.key === thinkingLevel)?.label
    : undefined;

  const orderedModels = useMemo(
    () =>
      orderModelsByFamily(
        freeTier
          ? COMPOSER_MODELS
              .filter((model) => model.key === "auto")
              .map((model) => ({
                ...model,
                label: "Free",
              }))
          : COMPOSER_MODELS,
      ),
    [freeTier],
  );

  useEffect(() => {
    if (freeTier && selectedKey !== "auto") void setModelSelection("auto");
  }, [freeTier, selectedKey]);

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

  const selectThinkingLevel = useCallback(
    (level: ThinkingLevel | undefined) => {
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(
        () => {},
      );
      void setThinkingLevel(level).catch(() =>
        Alert.alert(
          "Could not save thinking level",
          "Try selecting it again.",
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
        accessibilityLabel={`${modePrefix}Model: ${selectedModel.label}${thinkingLabel ? `, thinking ${thinkingLabel}` : ""}`}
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
        className="bg-muted/50"
      >
        <Text
          variant="secondary"
          weight="medium"
          tone={isPinned ? "default" : "muted"}
          numberOfLines={1}
          ellipsizeMode="tail"
          className="shrink text-[13px]"
          style={isIos ? undefined : { includeFontPadding: false }}
        >
          {modePrefix}{selectedModel.label}
          {thinkingLabel ? ` · ${thinkingLabel}` : ""}
        </Text>
      </Trigger>

      <BottomSheetModal
        ref={sheetRef}
        snapPoints={[...SHEET_SNAP_POINTS]}
        enablePanDownToClose
        onClose={finishClose}
      >
        <View className="flex-row items-center justify-center px-5 pt-1 pb-3">
          <Text variant="label" weight="medium" className="text-[16px]">
            {freeTier ? "Free plan" : mode ? "Model & work mode" : "Models"}
          </Text>
        </View>

        {freeTier ? (
          <FreePlanUpgrade
            bottomInset={insets.bottom}
            onDismiss={closeMenu}
            onUpgrade={() => {
              closeMenu();
              router.push("/settings/billing");
            }}
          />
        ) : (
          <>
            <ScrollView
              nestedScrollEnabled
              showsVerticalScrollIndicator={false}
              contentContainerStyle={{ paddingBottom: 8 }}
              keyboardShouldPersistTaps="handled"
            >
          {mode ? (
            <View className="mb-2">
              <Text
                variant="caption"
                tone="muted"
                weight="medium"
                className="px-5 pt-1 pb-1 tracking-wide uppercase"
              >
                Work mode
              </Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Work mode: ${mode.label}`}
                accessibilityState={{ expanded: modesOpen, disabled: workModeLocked }}
                disabled={workModeLocked}
                className="min-h-[50px] flex-row items-center gap-2 px-5 active:bg-foreground/5"
                onPress={() => setModesOpen((open) => !open)}
              >
                <Text variant="body" className="flex-1">Work mode</Text>
                <Text variant="body" tone="muted">{mode.label}</Text>
                <Icon as={ChevronDownIcon} size={15} className="text-muted-foreground" />
              </Pressable>
              {modesOpen && WORK_MODES.map(({ key, label }) => (
                <Pressable
                  key={key}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: key === mode.key, disabled: workModeLocked }}
                  disabled={workModeLocked}
                  className="min-h-12 flex-row items-center justify-between px-5 active:bg-foreground/5"
                  onPress={() => {
                    void setActiveWorkMode(key).catch(() =>
                      Alert.alert("Could not save work mode", "Check your connection and try again."),
                    );
                    closeMenu();
                  }}
                >
                  <Text variant="body">{label}</Text>
                  {key === mode.key && <Icon as={CheckIcon} className="text-foreground size-5" />}
                </Pressable>
              ))}
            </View>
          ) : null}
          <View className="mb-2">
            <Text
              variant="caption"
              tone="muted"
              weight="medium"
              className="px-5 pt-1 pb-1 tracking-wide uppercase"
            >
              Thinking level
            </Text>
            <Pressable
              accessibilityRole="radio"
              accessibilityLabel="Thinking level: Auto"
              accessibilityState={{ checked: thinkingLevel === undefined }}
              className="min-h-12 flex-row items-center justify-between px-5 active:bg-foreground/5"
              onPress={() => selectThinkingLevel(undefined)}
            >
              <Text variant="body">Auto</Text>
              {thinkingLevel === undefined && (
                <Icon as={CheckIcon} className="text-foreground size-5" />
              )}
            </Pressable>
            {THINKING_LEVELS.map((level) => (
              <Pressable
                key={level.key}
                accessibilityRole="radio"
                accessibilityLabel={`Thinking level: ${level.label}`}
                accessibilityState={{ checked: thinkingLevel === level.key }}
                className="min-h-12 flex-row items-center justify-between px-5 active:bg-foreground/5"
                onPress={() => selectThinkingLevel(level.key)}
              >
                <Text variant="body">{level.label}</Text>
                {thinkingLevel === level.key && (
                  <Icon as={CheckIcon} className="text-foreground size-5" />
                )}
              </Pressable>
            ))}
          </View>
          <View>
            {orderedModels.map((model) => (
              <ModelOption
                key={model.key}
                model={model}
                isSelected={model.key === selectedModel.key}
                onPress={() => selectModel(model.key)}
              />
            ))}
          </View>
            </ScrollView>
            <View
              className="px-5 pt-2"
              style={{ paddingBottom: Math.max(insets.bottom, 12) }}
            >
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Done"
                className="bg-foreground h-[50px] items-center justify-center rounded-full active:opacity-85"
                onPress={closeMenu}
              >
                <Text weight="semibold" className="text-background text-[16px]">
                  Done
                </Text>
              </Pressable>
            </View>
          </>
        )}
      </BottomSheetModal>
    </>
  );
}

function FreePlanUpgrade({
  bottomInset,
  onDismiss,
  onUpgrade,
}: {
  readonly bottomInset: number;
  readonly onDismiss: () => void;
  readonly onUpgrade: () => void;
}) {
  return (
    <View
      className="flex-1 px-5 pt-2"
      style={{ paddingBottom: Math.max(bottomInset, 12) }}
    >
      <View className="flex-1 justify-center gap-5">
        <View className="items-center gap-2 px-4">
          <View className="bg-primary/15 rounded-full px-3 py-1">
            <Text variant="caption" weight="semibold" tone="primary">
              PEARL MONTHLY
            </Text>
          </View>
          <Text variant="title" weight="semibold" className="text-center">
            Unlock the full Pearl experience
          </Text>
          <Text variant="body" tone="muted" className="text-center">
            Free keeps things simple. Upgrade when you want more control,
            capability, and room to work.
          </Text>
        </View>

        <View className="bg-muted/50 gap-3 rounded-[18px] px-4 py-4">
          {[
            "Every available model",
            "Thinking levels and specialized work modes",
            "Cloud Coding and higher usage limits",
          ].map((benefit) => (
            <View key={benefit} className="flex-row items-center gap-3">
              <View className="bg-primary size-5 items-center justify-center rounded-full">
                <Text variant="caption" weight="semibold" className="text-primary-foreground">
                  ✓
                </Text>
              </View>
              <Text variant="body" className="flex-1">
                {benefit}
              </Text>
            </View>
          ))}
        </View>
      </View>

      <View className="gap-1 pt-3">
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Upgrade to Pearl Monthly"
          className="bg-primary h-[50px] items-center justify-center rounded-full active:opacity-85"
          onPress={onUpgrade}
        >
          <Text variant="label" weight="semibold" className="text-primary-foreground">
            Upgrade to Pearl Monthly
          </Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Keep using Free"
          className="h-11 items-center justify-center active:opacity-60"
          onPress={onDismiss}
        >
          <Text variant="secondary" weight="medium" tone="muted">
            Keep using Free
          </Text>
        </Pressable>
      </View>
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
  const isAuto = model.key === "auto";
  const caption = isAuto
    ? model.label.includes("Free")
      ? "Included with your free account"
      : "Best for everyday requests"
    : [model.company === "Pearl" ? null : model.company,
       model.openWeight ? "Open" : null]
        .filter(Boolean)
        .join(" · ");

  return (
    <Pressable
      accessibilityRole="menuitem"
      accessibilityState={{ selected: isSelected }}
      className="min-h-[52px] flex-row items-center justify-between gap-3 px-5 py-3 active:bg-foreground/5"
      onPress={onPress}
    >
      <View className="min-w-0 flex-1 flex-row items-center gap-3">
        <View className="size-5 shrink-0 items-center justify-center opacity-70">
          <ModelProviderMark model={model} />
        </View>
        <View className="min-w-0 flex-1">
          <Text
            variant="body"
            tone="default"
            weight={isSelected ? "medium" : "regular"}
            numberOfLines={1}
            className="text-[16px] leading-[22px]"
          >
            {model.label}
          </Text>
          {caption ? (
            <Text
              variant="secondary"
              tone="muted"
              numberOfLines={1}
              className="mt-0.5 text-[13px] leading-[18px]"
            >
              {caption}
            </Text>
          ) : null}
        </View>
      </View>

      {isSelected ? (
        <Icon as={CheckIcon} className="text-foreground size-5 shrink-0" />
      ) : null}
    </Pressable>
  );
}

function ModelProviderMark({ model }: { readonly model: ComposerModel }) {
  const foreground = usePearlForeground();

  if (model.key === "auto") {
    return <Icon as={CpuIcon} className="text-foreground/80 size-4" />;
  }

  const color = foreground;

  switch (model.company) {
    case "OpenAI":
      return (
        <Svg width={16} height={16} viewBox="0 0 24 24" fill="none">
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
        <Svg width={16} height={16} viewBox="0 0 24 24" fill="none">
          <Path
            d="M12 2C12 7.8 16.2 12 22 12C16.2 12 12 16.2 12 22C12 16.2 7.8 12 2 12C7.8 12 12 7.8 12 2Z"
            fill={color}
            fillOpacity={0.75}
          />
        </Svg>
      );
    case "Anthropic":
      return (
        <Svg width={16} height={16} viewBox="0 0 24 24" fill="none">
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
        <Svg width={16} height={16} viewBox="0 0 24 24" fill="none">
          <Circle cx={12} cy={12} r={7.2} stroke={color} strokeWidth={1.8} strokeOpacity={0.78} />
          <Line x1={5} y1={19} x2={19} y2={5} stroke={color} strokeWidth={1.8} strokeLinecap="round" strokeOpacity={0.78} />
        </Svg>
      );
    case "Z.ai":
      return (
        <Svg width={16} height={16} viewBox="0 0 24 24" fill="none">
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
        <Svg width={16} height={16} viewBox="0 0 24 24" fill="none">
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
        <Svg width={16} height={16} viewBox="0 0 24 24" fill="none">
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
