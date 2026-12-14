import { useCallback, useState } from "react";
import {
  ActionSheetIOS,
  Alert,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  View,
} from "react-native";
import { router, useFocusEffect } from "expo-router";
import { ChevronRightIcon } from "@/components/ui/icons";

import { CoderToolsList } from "@/components/settings/code-section";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { Section } from "@/components/ui/section";
import { Text } from "@/components/ui/text";
import { TextField } from "@/components/ui/text-field";
import {
  DEFAULT_CODER_SETTINGS,
  fetchCoderSettings,
  updateCoderSettings,
  type CoderModelMode,
  type CoderPrMode,
  type CoderPushApproval,
  type CoderSettings,
  type CoderSettingsPatch,
} from "@/src/coder-settings-client";
import {
  getConnections,
  type ConnectionStatus,
} from "@/src/connections-client";
import { getCredentialConnections } from "@/src/credentials-client";
import {
  fetchSandboxSettings,
  type SandboxSettings,
} from "@/src/sandbox-settings-client";
import type { VaultCredentialStatus } from "../../../../lib/connections/credential-providers";

const MODEL_LABELS: Record<CoderModelMode, string> = {
  auto: "Auto",
  fast: "Fast",
  frontier: "Frontier",
};

const PR_LABELS: Record<CoderPrMode, string> = {
  draft: "Draft",
  ready: "Ready for review",
};

const PUSH_LABELS: Record<CoderPushApproval, string> = {
  ask: "Ask first",
  auto: "Auto-push",
};

function openPicker<T extends string>({
  title,
  message,
  options,
  onSelect,
}: {
  title: string;
  message?: string;
  options: readonly { value: T; label: string }[];
  onSelect: (value: T) => void;
}) {
  if (Platform.OS === "ios") {
    ActionSheetIOS.showActionSheetWithOptions(
      {
        title,
        message,
        options: [...options.map((o) => o.label), "Cancel"],
        cancelButtonIndex: options.length,
      },
      (index) => {
        const picked = options[index];
        if (picked) onSelect(picked.value);
      },
    );
    return;
  }
  Alert.alert(title, message, [
    ...options.map((o) => ({
      text: o.label,
      onPress: () => onSelect(o.value),
    })),
    { text: "Cancel", style: "cancel" },
  ]);
}

export function CoderBehavior() {
  const [settings, setSettings] = useState<CoderSettings>(
    DEFAULT_CODER_SETTINGS,
  );
  const [loaded, setLoaded] = useState(false);
  const [saving, setSaving] = useState(false);
  const [repoModalOpen, setRepoModalOpen] = useState(false);
  const [repoDraft, setRepoDraft] = useState("");
  const [repoError, setRepoError] = useState<string | null>(null);

  useFocusEffect(
    useCallback(() => {
      let cancelled = false;
      void fetchCoderSettings()
        .then((next) => {
          if (!cancelled) {
            setSettings(next);
            setLoaded(true);
          }
        })
        .catch(() => {
          if (!cancelled) setLoaded(true);
        });
      return () => {
        cancelled = true;
      };
    }, []),
  );

  const applyPatch = useCallback(
    async (patch: CoderSettingsPatch): Promise<boolean> => {
      const prev = settings;
      setSettings((cur) => ({ ...cur, ...patch }));
      setSaving(true);
      try {
        const updated = await updateCoderSettings(patch);
        setSettings(updated);
        return true;
      } catch (err) {
        setSettings(prev);
        const message =
          err instanceof Error ? err.message : "Could not save Coder settings.";
        Alert.alert("Could not save", message);
        return false;
      } finally {
        setSaving(false);
      }
    },
    [settings],
  );

  const pickModel = () =>
    openPicker<CoderModelMode>({
      title: "Coder model",
      message: "Auto routes routine edits to Fast and hard tasks to Frontier.",
      options: [
        { value: "auto", label: "Auto (Recommended)" },
        { value: "fast", label: "Fast — Quick edits" },
        { value: "frontier", label: "Frontier — Deep reasoning" },
      ],
      onSelect: (modelMode) => {
        if (modelMode !== settings.modelMode) {
          void applyPatch({ modelMode });
        }
      },
    });

  const pickPrMode = () =>
    openPicker<CoderPrMode>({
      title: "Pull requests",
      options: [
        { value: "draft", label: "Always draft (Recommended)" },
        { value: "ready", label: "Ready for review" },
      ],
      onSelect: (prMode) => {
        if (prMode !== settings.prMode) {
          void applyPatch({ prMode });
        }
      },
    });

  const pickPushApproval = () =>
    openPicker<CoderPushApproval>({
      title: "Push approvals",
      message:
        "Merges and production deploys always require approval. Pushes to main/master are always blocked.",
      options: [
        { value: "ask", label: "Ask before first push (Recommended)" },
        { value: "auto", label: "Auto-push feature branches" },
      ],
      onSelect: (pushApproval) => {
        if (pushApproval !== settings.pushApproval) {
          void applyPatch({ pushApproval });
        }
      },
    });

  const openRepoModal = () => {
    setRepoDraft(settings.defaultRepo ?? "");
    setRepoError(null);
    setRepoModalOpen(true);
  };

  const saveDefaultRepo = async () => {
    const trimmed = repoDraft.trim();
    if (trimmed && !/^(https?:\/\/github\.com\/)?[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+(\.git)?\/?$/i.test(trimmed)) {
      setRepoError('Use "owner/repo" format (e.g. acme/app).');
      return;
    }
    setRepoError(null);
    const ok = await applyPatch({ defaultRepo: trimmed || null });
    if (ok) {
      setRepoModalOpen(false);
    }
  };

  const clearDefaultRepo = async () => {
    setRepoError(null);
    const ok = await applyPatch({ defaultRepo: null });
    if (ok) {
      setRepoModalOpen(false);
    }
  };

  return (
    <>
      <Section title="Behavior">
        <BehaviorRow
          label="Model"
          value={loaded ? MODEL_LABELS[settings.modelMode] : "…"}
          onPress={pickModel}
          showSeparator
        />
        <BehaviorRow
          label="Pull requests"
          value={loaded ? PR_LABELS[settings.prMode] : "…"}
          onPress={pickPrMode}
          showSeparator
        />
        <BehaviorRow
          label="Push approvals"
          value={loaded ? PUSH_LABELS[settings.pushApproval] : "…"}
          onPress={pickPushApproval}
          showSeparator
        />
        <BehaviorRow
          label="Default repo"
          value={loaded ? (settings.defaultRepo ?? "None") : "…"}
          onPress={openRepoModal}
        />
      </Section>

      <Modal
        visible={repoModalOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setRepoModalOpen(false)}
      >
        <View className="flex-1 items-center justify-center bg-black/50 px-5">
          <View className="w-full max-w-[360px] gap-3 rounded-[24px] bg-card p-5">
            <View className="gap-1">
              <Text variant="label" weight="semibold" className="text-[17px]">
                Default repository
              </Text>
              <Text variant="caption" tone="muted">
                Used when you ask Coder to work on code without naming a repo.
              </Text>
            </View>

            <TextField
              value={repoDraft}
              onChangeText={(text) => {
                setRepoDraft(text);
                if (repoError) setRepoError(null);
              }}
              placeholder="owner/repo"
              autoCapitalize="none"
              autoCorrect={false}
              autoFocus
              returnKeyType="done"
              onSubmitEditing={() => void saveDefaultRepo()}
            />

            {repoError ? (
              <Text variant="caption" className="text-destructive">
                {repoError}
              </Text>
            ) : null}

            <View className="mt-1 flex-row items-center justify-end gap-2">
              {settings.defaultRepo ? (
                <Button
                  variant="ghost"
                  size="sm"
                  label="Clear"
                  disabled={saving}
                  onPress={() => void clearDefaultRepo()}
                />
              ) : null}
              <Button
                variant="secondary"
                size="sm"
                label="Cancel"
                disabled={saving}
                onPress={() => setRepoModalOpen(false)}
              />
              <Button
                variant="primary"
                size="sm"
                label={saving ? "Saving…" : "Save"}
                disabled={saving}
                onPress={() => void saveDefaultRepo()}
              />
            </View>
          </View>
        </View>
      </Modal>
    </>
  );
}

function BehaviorRow({
  label,
  value,
  onPress,
  showSeparator,
}: {
  readonly label: string;
  readonly value: string;
  readonly onPress: () => void;
  readonly showSeparator?: boolean;
}) {
  return (
    <View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${label}, ${value}`}
        onPress={onPress}
        className="min-h-[48px] flex-row items-center justify-between gap-3 px-4 py-3 active:bg-muted/80"
      >
        <Text variant="body" className="text-[15px]">
          {label}
        </Text>
        <View className="min-w-0 shrink flex-row items-center gap-1">
          <Text
            variant="secondary"
            tone="muted"
            numberOfLines={1}
            className="text-right"
          >
            {value}
          </Text>
          <Icon
            as={ChevronRightIcon}
            className="text-muted-foreground/50 size-4 shrink-0"
          />
        </View>
      </Pressable>
      {showSeparator ? (
        <View
          className="ml-4 bg-border"
          style={{ height: StyleSheet.hairlineWidth }}
        />
      ) : null}
    </View>
  );
}

/** Compact single-row link to Computer Use sandbox limits under Advanced. */
export function CoderAdvanced() {
  const [settings, setSettings] = useState<SandboxSettings | null>(null);

  useFocusEffect(
    useCallback(() => {
      let cancelled = false;
      void fetchSandboxSettings()
        .then((next) => {
          if (!cancelled) setSettings(next);
        })
        .catch(() => {
          if (!cancelled) setSettings(null);
        });
      return () => {
        cancelled = true;
      };
    }, []),
  );

  const summary = settings
    ? `${settings.coderVcpus} vCPU${settings.coderVcpus === 1 ? "" : "s"} · ${settings.coderTimeoutMinutes} min`
    : "…";

  return (
    <View className="gap-2">
      <Section title="Advanced">
        <BehaviorRow
          label="Sandbox"
          value={summary}
          onPress={() => router.push("/settings/computer-use")}
        />
      </Section>
      <Text variant="caption" tone="muted" className="px-2 leading-4">
        Isolated Vercel Sandbox with Node, git, and pnpm. Stops automatically
        when its lifetime ends.
      </Text>
    </View>
  );
}

export function CoderTools() {
  const [connections, setConnections] = useState<
    readonly ConnectionStatus[] | null
  >(null);
  const [credentials, setCredentials] = useState<
    readonly VaultCredentialStatus[] | null
  >(null);

  useFocusEffect(
    useCallback(() => {
      let cancelled = false;
      void Promise.all([
        getConnections().catch(() => null),
        getCredentialConnections().catch(() => null),
      ]).then(([nextConnections, nextCredentials]) => {
        if (cancelled) return;
        setConnections(nextConnections);
        setCredentials(nextCredentials);
      });
      return () => {
        cancelled = true;
      };
    }, []),
  );

  return (
    <Section title="Accounts & tools">
      <CoderToolsList connections={connections} credentials={credentials} />
    </Section>
  );
}
