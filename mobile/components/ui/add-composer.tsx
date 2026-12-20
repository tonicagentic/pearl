import type { ReactNode } from "react";
import {
  Pressable,
  ScrollView,
  type TextInputProps,
  type TextStyle,
  TextInput,
  View,
} from "react-native";
import { BottomSheet, RNHostView } from "@expo/ui";
import { DrawerGlassButton } from "@/components/navigation/drawer-glass-button";
import { CheckIcon, ChevronLeftIcon, XIcon } from "@/components/ui/icons";
import { useCSSVariable } from "uniwind";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { Text, textVariants } from "@/components/ui/text";
import { cn } from "@/lib/utils";
import {
  usePearlMutedBackground,
  usePearlScreenBackground,
} from "@/src/navigation-theme";

type ComposerSnapPoint = "half" | "full";

const DEFAULT_SNAP_POINTS: ComposerSnapPoint[] = ["full"];

/**
 * Shared create sheet for projects, tasks, and agents.
 * Naming step: X + centered sheet title, large centered name, bottom stadium CTA.
 * Later steps: back + body/hero, same bottom CTA.
 */
export function AddComposer({
  open,
  onClose,
  onSubmit,
  canSubmit,
  busy,
  sheetTitle,
  submitLabel = "Create",
  submitAccessibilityLabel,
  leading = "close",
  onLeadingPress,
  showTitleField = true,
  title = "",
  onChangeTitle,
  titlePlaceholder = "",
  titleAccessibilityLabel,
  titleMaxLength = 120,
  titleAutoFocus = true,
  snapPoints = DEFAULT_SNAP_POINTS,
  scrollable = false,
  hero,
  footer,
  propertyBar,
  linearStyle = false,
  showHeaderSubmit = false,
  titleInputClassName,
  titleInputStyle,
  titleFieldLeading,
  titleFieldTopSpacing = 0,
  showSubmit = true,
  children,
  error,
}: {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly onSubmit: () => void;
  readonly canSubmit: boolean;
  readonly busy: boolean;
  readonly sheetTitle: string;
  readonly submitLabel?: string;
  readonly submitAccessibilityLabel?: string;
  readonly leading?: "close" | "back";
  /** Defaults to `onClose` when leading is close. */
  readonly onLeadingPress?: () => void;
  readonly showTitleField?: boolean;
  readonly title?: string;
  readonly onChangeTitle?: (value: string) => void;
  readonly titlePlaceholder?: string;
  readonly titleAccessibilityLabel?: string;
  readonly titleMaxLength?: number;
  readonly titleAutoFocus?: boolean;
  readonly snapPoints?: ComposerSnapPoint[];
  /** Fill the sheet and scroll (agent mark picker / long details). */
  readonly scrollable?: boolean;
  readonly hero?: ReactNode;
  /** Row above the primary CTA (template chip, toggles, etc.). */
  readonly footer?: ReactNode;
  /** Inline bar for quick property chips (status, priority, dates, etc.). */
  readonly propertyBar?: ReactNode;
  /** Opt-in Linear-like create chrome/layout. */
  readonly linearStyle?: boolean;
  /** Render checkmark submit button in the header. */
  readonly showHeaderSubmit?: boolean;
  /** Optional title input class/style overrides for specific flows. */
  readonly titleInputClassName?: string;
  readonly titleInputStyle?: TextStyle;
  readonly titleFieldLeading?: ReactNode;
  readonly titleFieldTopSpacing?: number;
  /** Hide the stadium CTA (template browse). */
  readonly showSubmit?: boolean;
  readonly children?: ReactNode;
  readonly error?: string | null;
}) {
  const insets = useSafeAreaInsets();
  const backgroundColor = usePearlScreenBackground();
  const mutedBackground = usePearlMutedBackground();
  const placeholderColor = useCSSVariable("--color-muted-foreground") as
    | string
    | undefined;
  const sheetSnapPoints = [...snapPoints];
  const handleLeading = onLeadingPress ?? onClose;
  const LeadingIcon = leading === "back" ? ChevronLeftIcon : XIcon;
  const ctaLabel = busy ? `${submitLabel}…` : submitLabel;
  // iOS clips a bare 42pt input: fontSize must ship with lineHeight +
  // vertical padding and an explicit minHeight, or the placeholder's
  // ascenders are cut off (the clipped "Project name" in review).
  const linearTitleStyle: TextStyle = {
    fontSize: 27,
    lineHeight: 34,
    fontWeight: "600",
    letterSpacing: -0.2,
    paddingVertical: 6,
    minHeight: 46,
  };
  const titleInputProps: TextInputProps = {
    accessibilityLabel: titleAccessibilityLabel ?? titlePlaceholder,
    autoFocus: titleAutoFocus,
    maxLength: titleMaxLength,
    onChangeText: onChangeTitle,
    onSubmitEditing: onSubmit,
    placeholder: titlePlaceholder,
    placeholderTextColor: placeholderColor,
    returnKeyType: "next",
    value: title,
    style: linearStyle
      ? [linearTitleStyle, titleInputStyle]
      : titleInputStyle,
  };
  const titleInput = (
    <TextInput
      className={cn(
        linearStyle
          ? "min-w-0 flex-1 text-foreground"
          : cn(
              "w-full text-center tracking-tight",
              textVariants({ variant: "display" }),
            ),
        titleInputClassName,
      )}
      {...titleInputProps}
    />
  );

  const header = (
    <View className="mb-2 flex-row items-center justify-between">
      {linearStyle ? (
        <DrawerGlassButton
          accessibilityLabel={leading === "back" ? "Back" : "Close"}
          onPress={handleLeading}
        >
          <Icon as={LeadingIcon} className="size-5 text-foreground" />
        </DrawerGlassButton>
      ) : (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={leading === "back" ? "Back" : "Close"}
          hitSlop={8}
          className="z-10 h-10 w-10 items-center justify-center rounded-full bg-muted active:opacity-80"
          onPress={handleLeading}
        >
          <Icon as={LeadingIcon} className="size-5 text-foreground" />
        </Pressable>
      )}
      <View
        pointerEvents="none"
        className="absolute inset-x-0 items-center justify-center"
      >
        <Text variant="label" weight="semibold">
          {sheetTitle}
        </Text>
      </View>
      {linearStyle && showHeaderSubmit ? (
        <View style={{ opacity: canSubmit && !busy ? 1 : 0.35 }}>
          <DrawerGlassButton
            accessibilityLabel={submitAccessibilityLabel ?? submitLabel}
            onPress={canSubmit && !busy ? onSubmit : undefined}
          >
            <Icon as={CheckIcon} className="size-5 text-foreground" />
          </DrawerGlassButton>
        </View>
      ) : (
        <View className="h-10 w-10" />
      )}
    </View>
  );

  const body = showTitleField ? (
    <View
      className={cn(
        linearStyle
          ? "flex-1 items-start justify-start px-1"
          : "min-h-[160px] flex-1 items-center justify-center px-2",
      )}
      style={linearStyle ? { paddingTop: titleFieldTopSpacing } : undefined}
    >
      {error ? (
        <Text
          variant="secondary"
          tone="destructive"
          className={cn("mb-3", linearStyle ? "text-left" : "text-center")}
        >
          {error}
        </Text>
      ) : null}
      {linearStyle && titleFieldLeading ? (
        // Icon sits inline with the name (Linear), not stacked above it.
        <View className="w-full flex-row items-start gap-3">
          <View className="pt-1">{titleFieldLeading}</View>
          {titleInput}
        </View>
      ) : (
        titleInput
      )}
      {children ? (
        <View className={cn("w-full", linearStyle ? "mt-2" : "mt-4")}>
          {children}
        </View>
      ) : null}
    </View>
  ) : (
    <View className="flex-1">
      {hero ? <View className="mb-4 items-center">{hero}</View> : null}
      {error ? (
        <Text variant="secondary" tone="destructive" className="mb-3">
          {error}
        </Text>
      ) : null}
      {children}
    </View>
  );
  const meta = propertyBar ? <View className="pb-2 pt-1">{propertyBar}</View> : null;

  const bottom =
    footer || showSubmit ? (
      <View
        className="gap-3 pt-2"
        style={{ paddingBottom: Math.max(insets.bottom, 12) }}
      >
        {footer}
        {showSubmit ? (
          <Button
            accessibilityLabel={submitAccessibilityLabel ?? submitLabel}
            label={ctaLabel}
            loading={busy}
            loadingLabel={`${submitLabel}…`}
            disabled={!canSubmit}
            onPress={onSubmit}
          />
        ) : null}
      </View>
    ) : (
      <View style={{ height: Math.max(insets.bottom, 12) }} />
    );

  return (
    <>
      {linearStyle && open ? (
        // Backdrop wash for the presenter area the native sheet leaves
        // visible above the card — behind the status bar (time/icons).
        // The sheet is a separate native VC on top, so only that top
        // strip of this wash ever shows; the card itself is untouched.
        // Negative top reaches past the native header to the window top.
        <View
          pointerEvents="none"
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          style={{
            position: "absolute",
            top: -(insets.top + 96),
            left: 0,
            right: 0,
            bottom: 0,
            backgroundColor: mutedBackground,
            zIndex: 10,
          }}
        />
      ) : null}
      <BottomSheet
        isPresented={open}
        onDismiss={onClose}
        snapPoints={sheetSnapPoints}
        showDragIndicator={!linearStyle}
        containerColor={backgroundColor}
        contentPadding={{ top: 4, left: 0, right: 0, bottom: 0 }}
      >
        <RNHostView>
          <View className="flex-1" style={{ backgroundColor }}>
            <View className="flex-1 px-5 pt-1" style={{ backgroundColor }}>
            {header}
            {scrollable ? (
              <ScrollView
                keyboardShouldPersistTaps="handled"
                showsVerticalScrollIndicator={false}
                contentContainerClassName="grow pb-2"
                style={{ flex: 1 }}
              >
                {body}
              </ScrollView>
            ) : (
              <View className="flex-1">{body}</View>
            )}
            {meta}
            {bottom}
          </View>
        </View>
        </RNHostView>
      </BottomSheet>
    </>
  );
}
