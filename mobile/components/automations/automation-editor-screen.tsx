import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Alert,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  Switch,
  View,
} from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import {
  BellIcon,
  MailIcon,
  PlusIcon,
  ZapIcon,
  XIcon,
} from "@/components/ui/icons";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useCSSVariable } from "uniwind";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { TriggerPickerModal } from "@/components/automations/trigger-picker";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { IconButton } from "@/components/ui/icon-button";
import { LoadingCenter } from "@/components/ui/loading-center";
import { RetryBanner } from "@/components/ui/retry-banner";
import { Text, TEXT_METRICS } from "@/components/ui/text";
import { TextField } from "@/components/ui/text-field";
import {
  formatScheduleSummary,
  normalizeTriggerConfig,
} from "../../../lib/automations/schedule";
import type {
  PearlAutomationTriggerConfig,
  PearlAutomationTriggerKind,
} from "../../../lib/automations/types";
import { isTriggerKind } from "../../../lib/automations/types";
import {
  createAutomationRequest,
  deviceTimeZone,
  fetchAutomations,
  updateAutomationRequest,
} from "@/src/automations-client";
import {
  getPushPermissionStatus,
  requestPushNotificationPermission,
} from "@/src/push-notifications";
import { queryKeys } from "@/src/query-client";

function paramString(
  value: string | string[] | undefined,
): string | null {
  if (typeof value === "string" && value.trim().length > 0) return value;
  return null;
}

function paramInt(
  value: string | string[] | undefined,
): number | undefined {
  const raw = paramString(value);
  if (!raw) return undefined;
  const n = Number.parseInt(raw, 10);
  return Number.isFinite(n) ? n : undefined;
}

/** New / edit automation form matching the Grok-style sheet. */
export function AutomationEditorScreen() {
  const insets = useSafeAreaInsets();
  const queryClient = useQueryClient();
  const params = useLocalSearchParams<{
    id?: string;
    name?: string;
    instructions?: string;
    triggerKind?: string;
    hour?: string;
    minute?: string;
  }>();
  const editId = typeof params.id === "string" ? params.id : null;
  const isEdit = Boolean(editId);

  const backgroundColor = useCSSVariable("--color-background") as
    | string
    | undefined;
  const muted = useCSSVariable("--color-muted") as string | undefined;
  const mutedFg = useCSSVariable("--color-muted-foreground") as
    | string
    | undefined;
  const card = useCSSVariable("--color-card") as string | undefined;
  const border = useCSSVariable("--color-border") as string | undefined;
  const primary = useCSSVariable("--color-primary") as string | undefined;

  const listQuery = useQuery({
    queryKey: queryKeys.automations,
    queryFn: fetchAutomations,
    enabled: isEdit,
  });
  const existing = useMemo(
    () => listQuery.data?.find((row) => row.id === editId) ?? null,
    [editId, listQuery.data],
  );

  const [name, setName] = useState("");
  const [instructions, setInstructions] = useState("");
  const [triggerKind, setTriggerKind] =
    useState<PearlAutomationTriggerKind | null>(null);
  const [triggerConfig, setTriggerConfig] =
    useState<PearlAutomationTriggerConfig>({});
  const [notifyPush, setNotifyPush] = useState(true);
  const [notifyEmail, setNotifyEmail] = useState(true);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pushStatus, setPushStatus] = useState<
    "granted" | "denied" | "undetermined" | null
  >(null);
  const [error, setError] = useState<string | null>(null);
  const hydratedIdRef = useRef<string | null>(null);
  const timezone = deviceTimeZone();

  useEffect(() => {
    if (!existing) return;
    if (hydratedIdRef.current === existing.id) return;
    hydratedIdRef.current = existing.id;
    setName(existing.name);
    setInstructions(existing.instructions);
    setTriggerKind(existing.triggerKind);
    setTriggerConfig(existing.triggerConfig);
    setNotifyPush(existing.notifyPush);
    setNotifyEmail(existing.notifyEmail);
  }, [existing]);

  // Prefill create form from query params (e.g. Daily Brief from Today).
  useEffect(() => {
    if (isEdit) return;
    const prefillName = paramString(params.name);
    const prefillInstructions = paramString(params.instructions);
    const prefillKindRaw = paramString(params.triggerKind);
    if (prefillName) setName(prefillName);
    if (prefillInstructions) setInstructions(prefillInstructions);
    if (prefillKindRaw && isTriggerKind(prefillKindRaw)) {
      setTriggerKind(prefillKindRaw);
      setTriggerConfig(
        normalizeTriggerConfig(
          prefillKindRaw,
          {
            hour: paramInt(params.hour),
            minute: paramInt(params.minute),
          },
          timezone,
        ),
      );
    }
    // Only apply URL prefills on first mount for create.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- mount-only prefills
  }, []);

  useEffect(() => {
    void getPushPermissionStatus().then(setPushStatus);
  }, []);

  const canCreate =
    name.trim().length > 0 &&
    instructions.trim().length > 0 &&
    triggerKind !== null;

  const saveMutation = useMutation({
    mutationFn: async () => {
      if (!triggerKind) throw new Error("Add a trigger.");
      const body = {
        name: name.trim(),
        instructions: instructions.trim(),
        triggerKind,
        triggerConfig,
        timezone,
        notifyPush,
        notifyEmail,
        enabled: true,
      };
      if (isEdit && editId) {
        return updateAutomationRequest(editId, body);
      }
      return createAutomationRequest(body);
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.automations });
      router.back();
    },
    onError: (cause) => {
      setError(
        cause instanceof Error
          ? cause.message
          : "Could not save scheduled job.",
      );
    },
  });

  const close = useCallback(() => {
    router.back();
  }, []);

  const showEnableNotifications =
    notifyPush && pushStatus !== null && pushStatus !== "granted";

  return (
    <View style={{ flex: 1, backgroundColor }}>
      <View
        style={{ paddingTop: insets.top + 8 }}
        className="flex-row items-center justify-between px-4 pb-3"
      >
        <IconButton
          label="Close"
          icon={XIcon}
          iconSize={20}
          variant="muted"
          shape="circle"
          size="md"
          onPress={close}
        />
        <Text variant="title" className="text-[17px]">
          {isEdit ? "Edit Scheduled Job" : "New Scheduled Job"}
        </Text>
        <Button
          accessibilityLabel={isEdit ? "Save" : "Create"}
          label={isEdit ? "Save" : "Create"}
          loading={saveMutation.isPending}
          loadingLabel={isEdit ? "Saving…" : "Creating…"}
          variant="primary"
          size="sm"
          disabled={!canCreate}
          onPress={() => {
            setError(null);
            saveMutation.mutate();
          }}
        />
      </View>

      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        {isEdit && !existing ? (
          listQuery.isPending ? (
            <LoadingCenter />
          ) : listQuery.isError ? (
            <View className="flex-1 justify-center px-5">
              <RetryBanner
                message={
                  listQuery.error instanceof Error
                    ? listQuery.error.message
                    : "Failed to load scheduled job."
                }
                onPress={() => void listQuery.refetch()}
              />
            </View>
          ) : (
            <View className="flex-1 items-center justify-center gap-3 px-6">
              <Text variant="body" tone="muted" className="text-center">
                Scheduled job not found.
              </Text>
              <Button
                label="Close"
                variant="quiet"
                size="sm"
                className="self-center"
                onPress={close}
              />
            </View>
          )
        ) : (
        <ScrollView
          className="flex-1"
          contentContainerStyle={{
            paddingHorizontal: 16,
            paddingBottom: showEnableNotifications
              ? 120
              : Math.max(insets.bottom, 24),
          }}
          keyboardShouldPersistTaps="handled"
        >
          <View className="mb-5 items-center pt-2">
            <View
              style={{ backgroundColor: card ?? muted }}
              className="size-20 items-center justify-center rounded-3xl"
            >
              <Icon as={ZapIcon} className="size-9 text-foreground" />
            </View>
          </View>

          <TextField
            value={name}
            onChangeText={setName}
            placeholder="Scheduled Job Name"
            className="mb-5"
            style={{
              backgroundColor: card ?? muted,
              borderWidth: 0,
              fontSize: TEXT_METRICS.body.fontSize,
              lineHeight: TEXT_METRICS.body.lineHeight,
            }}
          />

          <Text variant="caption" className="mb-2 px-1 text-muted-foreground">
            Trigger
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={
              triggerKind ? "Change trigger" : "Add trigger"
            }
            onPress={() => setPickerOpen(true)}
            className="mb-5 items-center justify-center rounded-2xl border border-dashed px-4 py-5"
            style={{
              borderColor: border ?? mutedFg,
              backgroundColor: "transparent",
            }}
          >
            {triggerKind ? (
              <View className="items-center gap-1">
                <Text className="font-semibold text-foreground">
                  {formatScheduleSummary(
                    triggerKind,
                    triggerConfig,
                    timezone,
                  )}
                </Text>
                <Text variant="caption" className="text-muted-foreground">
                  Tap to change
                </Text>
              </View>
            ) : (
              <View className="flex-row items-center gap-2">
                <Icon as={PlusIcon} className="size-4 text-foreground" />
                <Text className="font-medium text-foreground">Add Trigger</Text>
              </View>
            )}
          </Pressable>

          <TextField
            label="Instructions"
            containerClassName="mb-5"
            value={instructions}
            onChangeText={setInstructions}
            placeholder="Tell the agent what it should do"
            multiline
            style={{
              minHeight: 144,
              backgroundColor: card ?? muted,
              borderWidth: 0,
              fontSize: TEXT_METRICS.body.fontSize,
              lineHeight: TEXT_METRICS.body.lineHeight,
            }}
          />

          <Text variant="caption" className="mb-2 px-1 text-muted-foreground">
            Notifications
          </Text>
          <View
            className="mb-4 overflow-hidden rounded-2xl"
            style={{ backgroundColor: card ?? muted }}
          >
            <NotifyRow
              icon={BellIcon}
              label="Push"
              value={notifyPush}
              onValueChange={setNotifyPush}
              trackColor={primary}
            />
            <View
              style={{ height: 1, backgroundColor: border ?? mutedFg, opacity: 0.3 }}
            />
            <NotifyRow
              icon={MailIcon}
              label="Email"
              value={notifyEmail}
              onValueChange={setNotifyEmail}
              trackColor={primary}
            />
          </View>

          {error ? (
            <Text variant="secondary" tone="destructive" className="mb-3 px-1">
              {error}
            </Text>
          ) : null}
        </ScrollView>
        )}
      </KeyboardAvoidingView>

      {showEnableNotifications ? (
        <View
          style={{
            paddingBottom: Math.max(insets.bottom, 12),
            backgroundColor: card ?? muted,
          }}
          className="absolute inset-x-0 bottom-0 border-t border-border px-4 pt-3"
        >
          <Pressable
            accessibilityRole="button"
            className="flex-row items-center gap-3 rounded-2xl px-1 py-2"
            onPress={() => {
              if (pushStatus === "denied") {
                Alert.alert(
                  "Notifications are off",
                  "Enable Pearl notifications in iOS Settings → Pearl.",
                );
                return;
              }
              void requestPushNotificationPermission().then(setPushStatus);
            }}
          >
            <View className="size-10 items-center justify-center rounded-full bg-muted">
              <Icon as={BellIcon} className="size-5 text-foreground" />
            </View>
            <View className="min-w-0 flex-1">
              <Text className="font-semibold">Enable Notifications</Text>
              <Text variant="caption" className="text-muted-foreground">
                Get reminded when this scheduled job finishes
              </Text>
            </View>
          </Pressable>
        </View>
      ) : null}

      <TriggerPickerModal
        open={pickerOpen}
        onClose={() => setPickerOpen(false)}
        onSelect={(kind) => {
          setTriggerKind(kind);
          setTriggerConfig({});
        }}
      />
    </View>
  );
}

function NotifyRow({
  icon: Glyph,
  label,
  value,
  onValueChange,
  trackColor,
}: {
  readonly icon: typeof BellIcon;
  readonly label: string;
  readonly value: boolean;
  readonly onValueChange: (next: boolean) => void;
  readonly trackColor?: string;
}) {
  return (
    <View className="flex-row items-center gap-3 px-4 py-3.5">
      <Icon as={Glyph} className="size-5 text-muted-foreground" />
      <Text className="flex-1 text-[16px]">{label}</Text>
      <Switch
        value={value}
        onValueChange={onValueChange}
        trackColor={{
          false: undefined,
          true: trackColor ?? "#34C759",
        }}
      />
    </View>
  );
}
